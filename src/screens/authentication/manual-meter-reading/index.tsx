'use client';

import {
  CalendarOutlined,
  CheckCircleOutlined,
  DeleteOutlined,
  FileTextOutlined,
  ReloadOutlined,
  SearchOutlined,
  CloudUploadOutlined
} from '@ant-design/icons';
import { K_SIZE_0, K_SIZE_8, NULL_VALUE, REQUIRED_MARK } from '@constant';
import { Button, Divider, Flex, Image, Input, Upload } from 'antd';
import ButtonBase from 'components/button';
import { AppDatePicker } from 'components/date-picker';
import { AppSelect } from 'components/select';
import CustomDropSearchMore from 'components/select/CustomDropSearchMore';
import Status, { KIND_STATUS, TYPE_STATUS } from 'components/status';
import { TextBase } from 'components/text';
import { ROUTES } from 'config/routes';
import type { Customer } from 'model/customer';
import PageWithBreadcrumb from 'layout/AppLayout/PageWithBreadcumb';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import { useCallback, useMemo, type ReactNode } from 'react';
import { API_DATE_INPUT_FORMATS, FORMAT_DATE_API, FORMAT_DATE_PARAMS } from 'utils/date';
import {
  formatDecimalInputWithCommas,
  formatNumberValueWithCommas,
  parseFormattedNumber
} from 'utils/number-input';
import {
  ManualMeterReadingOptions,
  ManualReadingMeter,
  ManualReadingRegister,
  ManualReadingStatus
} from './useManualMeterReading';
import useManualMeterReading from './useManualMeterReading';
import { getReadingStatusMeta } from '../reading-data-approval/utils';

dayjs.extend(customParseFormat);

const requiredMark = <span className="text-error-600">{REQUIRED_MARK}</span>;

/**
 * Kỳ ghi được vắt qua tháng (vd kỳ 10/2026 từ 20/09 đến 20/10) nhưng cả kỳ tổng dài tối đa 30 ngày
 * (ngày cuối − ngày đầu). Ô ngày chỉ chặn 30 ngày cho chính kỳ đang nhập; BE kiểm thêm cả kỳ tổng
 * (gộp các kỳ con đã có) và việc nối tiếp ngày cuối kỳ trước.
 */
const MAX_PERIOD_DAYS = 30;

const formatNumber = (value?: number) => {
  if (value === undefined || value === null || !Number.isFinite(value)) return NULL_VALUE;
  return formatNumberValueWithCommas(value);
};

const parseNumber = (value?: string | number) => {
  return parseFormattedNumber(value);
};

const getRegisterUsage = (register: ManualReadingRegister) => {
  const newIndex = parseNumber(register.newIndex);
  if (newIndex === undefined) return undefined;
  return newIndex - register.oldIndex;
};

const InfoBox = ({
  label,
  value,
  grouped = false
}: {
  label: string;
  value?: React.ReactNode;
  grouped?: boolean;
}) => (
  <div
    className={
      grouped
        ? 'min-w-0 border-l border-color-300 px-16 first:border-l-weight-none mobile:border-l-weight-none'
        : 'rounded-radius-m border border-color-300 bg-color-50 px-12 py-[10px]'
    }
  >
    <TextBase classNames="caption1 !text-color-700" text={label} />
    <div
      className={`mt-4 font-semibold text-color-900 ${grouped ? 'text-16' : 'min-h-20 text-14'}`}
    >
      {value || NULL_VALUE}
    </div>
  </div>
);

const MeterStatus = ({ status }: { status: ManualReadingStatus }) => {
  const meta =
    status === 'NOT_ENTERED'
      ? { label: 'Chưa nhập', type: TYPE_STATUS.DISABLED }
      : getReadingStatusMeta(status);
  return (
    <Status
      type={meta.type}
      kind={KIND_STATUS.SECONDARY}
      content={meta.label}
      contentStyle="whitespace-nowrap"
    />
  );
};

const MeterListItem = ({
  meter,
  selected,
  onSelect
}: {
  meter: ManualReadingMeter;
  selected: boolean;
  onSelect: () => void;
}) => (
  <button
    type="button"
    onClick={onSelect}
    className={`w-full rounded-radius-m border bg-color-50 p-12 text-left transition-colors ${
      selected ? 'border-primary-500 bg-primary-50' : 'border-color-300 hover:border-primary-500'
    }`}
  >
    <Flex align="start" gap={K_SIZE_8}>
      <div className="mt-[2px] flex size-24 shrink-0 items-center justify-center rounded-radius-m bg-link-50 text-link-600">
        <FileTextOutlined />
      </div>
      <div className="min-w-0 flex-1">
        <Flex align="center" justify="space-between" gap={K_SIZE_8}>
          <TextBase
            classNames="sub-title4 truncate !text-primary-700"
            text={`${meter.meterCode} | ${meter.serialNo}`}
          />
          <MeterStatus status={meter.status} />
        </Flex>
        <TextBase classNames="caption1 truncate !text-color-700" text={meter.address} />
        <TextBase
          classNames="caption1 !text-color-800"
          text={`Hệ số nhân: ${formatNumber(meter.multiplier)}`}
        />
      </div>
    </Flex>
  </button>
);

export interface ManualMeterReadingScreenProps {
  scope?: 'customer' | 'feeder';
  feederId?: string;
  /** Kỳ của lô chốt EVN khi mở từ danh sách lô — màn nhập dùng đúng kỳ này. */
  batchPeriod?: ManualMeterReadingOptions['batchPeriod'];
}

const ManualMeterReadingScreen = ({
  scope = 'customer',
  feederId,
  batchPeriod
}: ManualMeterReadingScreenProps) => {
  const isFeederScope = scope === 'feeder';
  const {
    filterDraft,
    filterApplied,
    filteredMeters,
    selectedMeter,
    selectedMeterId,
    selectedMeterMetrics,
    manualActiveEnergyIndex,
    canSaveManualReading,
    canSaveManualDraft,
    periodInfo,
    searchByOptions,
    searchLookupField,
    searchLookupOptions,
    searchLookupSearch,
    searchLookupLoading,
    selectedFeederCode,
    selectedFeederName,
    periodOptions,
    periodNoOptions,
    maxPhotoCount,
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
    onSelectMeterWithUnsavedCheck,
    onChangeRegister,
    onChangeReactiveIndex,
    onChangeNote,
    onSelectPhotos,
    onRemovePendingPhoto,
    onRemoveUploadedPhoto,
    onClearSelectedMeter,
    onSave
  } = useManualMeterReading({ scope, feederId, batchPeriod });

  const isSelectedMeterConfirmed = selectedMeter?.status === 'CONFIRMED';
  const isSelectedMeterWaitingConfirmed = selectedMeter?.status === 'SAVED';
  const readingFieldsDisabled =
    savingConfirm ||
    isSelectedMeterConfirmed ||
    (!isFeederScope && isSelectedMeterWaitingConfirmed);
  const photoCount =
    (selectedMeter?.uploadedPhotos.length ?? 0) + (selectedMeter?.pendingPhotos.length ?? 0);
  const saveDisabled =
    savingConfirm ||
    loadingMeters ||
    loadingDetail ||
    hasUnsyncedFilter ||
    isSelectedMeterConfirmed ||
    (!isFeederScope && !canSaveManualReading);

  const selectedCustomer =
    !isFeederScope && filterApplied.searchBy === 'CUSTOMER_CODE'
      ? (searchLookupOptions.find(({ value }) => value === filterApplied.customerCode)?.data as
          | Customer
          | undefined)
      : undefined;

  const breadcrumbList = useMemo(
    () => [
      { title: 'Chỉ số - Hoá đơn' },
      {
        title: isFeederScope ? 'Nhập chỉ số theo lộ' : 'Nhập chỉ số thủ công',
        key: isFeederScope ? ROUTES.EVN_READING_BATCH : ROUTES.MANUAL_METER_READING
      }
    ],
    [isFeederScope]
  );

  const hasUnsyncedPeriodInfo =
    filterDraft.periodCode !== filterApplied.periodCode ||
    filterDraft.periodNo !== filterApplied.periodNo ||
    filterDraft.periodFrom !== filterApplied.periodFrom ||
    filterDraft.periodTo !== filterApplied.periodTo ||
    filterDraft.readingDate !== filterApplied.readingDate;
  const periodFromDate = filterDraft.periodFrom
    ? dayjs(filterDraft.periodFrom, API_DATE_INPUT_FORMATS)
    : undefined;
  const periodToDate = filterDraft.periodTo
    ? dayjs(filterDraft.periodTo, API_DATE_INPUT_FORMATS)
    : undefined;

  const renderSearchLookupDropdown = useCallback(
    (menuInstance: ReactNode) => (
      <CustomDropSearchMore
        menuInstance={menuInstance}
        searchValue={searchLookupSearch}
        onChangeSearch={onSearchLookupOptions}
        onMore={() => {}}
        totalList={searchLookupOptions.length}
        total={searchLookupOptions.length}
        loading={searchLookupLoading}
      />
    ),
    [onSearchLookupOptions, searchLookupLoading, searchLookupOptions.length, searchLookupSearch]
  );

  return (
    <PageWithBreadcrumb breadcrumbList={breadcrumbList}>
      <section>
        {isFeederScope && (
          <>
            <Flex
              justify="space-between"
              align="center"
              gap={K_SIZE_8}
              className="mobile:flex-col mobile:items-start"
            >
              <div>
                <TextBase classNames="title4" text="Nhập chỉ số thủ công theo lộ" />
                <TextBase
                  classNames="body3 !text-color-700"
                  text="Nhập chỉ số các công tơ thuộc lộ theo kỳ ghi chỉ số"
                />
              </div>
              <Flex justify="end" gap={K_SIZE_8} className="mobile:w-full mobile:flex-col">
                <ButtonBase
                  type="ghost"
                  customContent={
                    <div className="flex items-center gap-8">
                      <CheckCircleOutlined />
                      <span>{savingConfirm ? 'Đang lưu...' : 'Lưu nháp'}</span>
                    </div>
                  }
                  disabled={
                    savingConfirm ||
                    loadingMeters ||
                    loadingDetail ||
                    hasUnsyncedFilter ||
                    isSelectedMeterConfirmed ||
                    isSelectedMeterWaitingConfirmed
                  }
                  onClick={() => onSave('DRAFT')}
                  classNames="mobile:w-full mobile:justify-center"
                />
              </Flex>
            </Flex>

            <Divider className="my-16" />
          </>
        )}
        <div className="mb-12 rounded-radius-l border border-color-300 bg-color-50 p-12">
          {isFeederScope && (
            <TextBase
              classNames="sub-title4 mb-12 !text-primary-700"
              text="1. Tìm kiếm lộ & kỳ ghi chỉ số"
            />
          )}
          <div
            className={`grid items-end gap-12 ${
              isFeederScope
                ? 'grid-cols-4 tablet:grid-cols-2'
                : 'grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)_minmax(0,1fr)_auto] tablet:grid-cols-2'
            } mobile:grid-cols-1`}
          >
            {!isFeederScope && (
              <AppSelect
                name="searchBy"
                label="Tìm theo"
                placeholder="Chọn tiêu chí"
                options={searchByOptions}
                value={filterDraft.searchBy}
                onSelectOption={({ key }) => onChangeFilter('searchBy', String(key))}
                disabled={savingConfirm}
              />
            )}
            <AppSelect
              name="customerCode"
              label={searchLookupField.label}
              placeholder={searchLookupField.placeholder}
              value={filterDraft.customerCode}
              options={searchLookupOptions}
              dropdownRender={renderSearchLookupDropdown}
              onOpenChange={onOpenSearchLookupDropdown}
              onSelectOption={({ key }) => onChangeFilter('customerCode', String(key))}
              suffix={<SearchOutlined className="text-color-600" />}
              disabled={savingConfirm}
            />
            {isFeederScope && (
              <>
                <AppSelect
                  name="periodCode"
                  label="Kỳ ghi chỉ số"
                  labelSuffix={requiredMark}
                  placeholder="Chọn kỳ"
                  options={periodOptions}
                  value={filterDraft.periodCode}
                  onSelectOption={({ key }) => onChangeFilter('periodCode', String(key))}
                />
                <AppSelect
                  name="periodNo"
                  label="Kỳ"
                  labelSuffix={requiredMark}
                  placeholder="Chọn kỳ"
                  options={periodNoOptions}
                  value={filterDraft.periodNo}
                  onSelectOption={({ key }) => onChangeFilter('periodNo', String(key))}
                />
                <AppDatePicker
                  name="periodFrom"
                  label="Từ ngày"
                  labelSuffix={requiredMark}
                  allowClear={false}
                  wrapperClassName="w-full"
                  value={
                    filterDraft.periodFrom
                      ? dayjs(filterDraft.periodFrom, API_DATE_INPUT_FORMATS)
                      : undefined
                  }
                  format={FORMAT_DATE_PARAMS}
                  disabledDate={(date) =>
                    Boolean(
                      periodToDate?.isValid() &&
                        (!date.isBefore(periodToDate, 'day') ||
                          periodToDate.diff(date, 'day') > MAX_PERIOD_DAYS)
                    )
                  }
                  onChange={(date) => {
                    onChangeFilter('periodFrom', date ? date.format(FORMAT_DATE_API) : '');
                  }}
                />
                <AppDatePicker
                  name="periodTo"
                  label="Đến ngày"
                  labelSuffix={requiredMark}
                  allowClear={false}
                  wrapperClassName="w-full"
                  value={
                    filterDraft.periodTo
                      ? dayjs(filterDraft.periodTo, API_DATE_INPUT_FORMATS)
                      : undefined
                  }
                  format={FORMAT_DATE_PARAMS}
                  disabledDate={(date) =>
                    Boolean(
                      periodFromDate?.isValid() &&
                        (!date.isAfter(periodFromDate, 'day') ||
                          date.diff(periodFromDate, 'day') > MAX_PERIOD_DAYS)
                    )
                  }
                  onChange={(date) => {
                    onChangeFilter('periodTo', date ? date.format(FORMAT_DATE_API) : '');
                  }}
                />
              </>
            )}
            <AppDatePicker
              name="readingDate"
              disabled={savingConfirm}
              label="Ngày ghi chỉ số"
              labelSuffix={requiredMark}
              wrapperClassName="w-full"
              value={
                filterDraft.readingDate
                  ? dayjs(filterDraft.readingDate, API_DATE_INPUT_FORMATS)
                  : undefined
              }
              format={FORMAT_DATE_PARAMS}
              onChange={(date) => {
                onChangeFilter('readingDate', date ? date.format(FORMAT_DATE_API) : '');
              }}
            />
            <Flex
              justify="end"
              gap={K_SIZE_8}
              className={`${isFeederScope ? 'col-span-full' : ''} mobile:w-full`}
            >
              <ButtonBase
                type="primary"
                leftIcon="IC_SEARCH_OUTLINE2"
                customContent={loadingMeters ? 'Đang tìm...' : 'Tìm kiếm'}
                onClick={onApplyFilter}
                disabled={loadingMeters || savingConfirm}
                classNames={`min-w-[112px] mobile:flex-1 mobile:justify-center ${
                  isFeederScope
                    ? ''
                    : '!border-link-700 !bg-link-700 !bg-none !text-color-50 hover:!bg-link-800 disabled:!opacity-l'
                }`}
              />
              <ButtonBase
                type="ghost"
                customContent="Xoá bộ lọc"
                onClick={onResetFilter}
                disabled={savingConfirm}
                classNames="min-w-[104px] mobile:flex-1 mobile:justify-center"
              />
            </Flex>
          </div>
          {isFeederScope && !hasUnsyncedPeriodInfo && (
            <div className="mt-12 flex min-h-32 flex-wrap items-center gap-x-8 gap-y-4 rounded-radius-m border border-link-200 bg-link-50 px-12 py-8 text-13 text-link-700">
              <CalendarOutlined />
              <span className="flex flex-wrap items-center gap-4">
                <span>
                  Kỳ ghi chỉ số: <b>{filterApplied.periodCode}</b> - Kỳ <b>{periodInfo.periodNo}</b>
                </span>
                <span aria-hidden="true">|</span>
                <span>
                  Từ ngày:{' '}
                  <b>
                    {periodInfo.from
                      ? dayjs(periodInfo.from, API_DATE_INPUT_FORMATS).format(FORMAT_DATE_PARAMS)
                      : NULL_VALUE}
                  </b>
                </span>
                <span aria-hidden="true">|</span>
                <span>
                  Đến ngày:{' '}
                  <b>
                    {periodInfo.to
                      ? dayjs(periodInfo.to, API_DATE_INPUT_FORMATS).format(FORMAT_DATE_PARAMS)
                      : NULL_VALUE}
                  </b>
                </span>
                <span aria-hidden="true">|</span>
                <span>
                  Ngày ghi: <b>{periodInfo.readingDate || NULL_VALUE}</b>
                </span>
              </span>
            </div>
          )}
          {hasUnsyncedFilter && (
            <div className="mt-8 rounded-radius-m border border-pending-200 bg-pending-50 px-12 py-8 text-13 font-semibold text-pending-700">
              Bộ lọc đã thay đổi. Vui lòng tìm kiếm lại trước khi lưu chỉ số.
            </div>
          )}
        </div>

        <div className="grid grid-cols-[minmax(248px,21%)_minmax(0,1fr)] gap-12 tablet:grid-cols-1">
          <aside className="flex min-h-[520px] flex-col rounded-radius-l border border-color-300 bg-color-50 p-12 tablet:min-h-0">
            <Flex align="start" justify="space-between" gap={K_SIZE_8}>
              <div>
                <TextBase
                  classNames="sub-title3 !text-color-900"
                  text={isFeederScope ? 'Danh sách công tơ theo lộ' : 'Danh sách công tơ'}
                />
                <TextBase
                  classNames="caption1 mt-4 !text-color-700"
                  text={`Tổng số công tơ: ${filteredMeters.length}`}
                />
              </div>
              <Button
                aria-label="Tải lại danh sách công tơ"
                title="Tải lại danh sách công tơ"
                icon={<ReloadOutlined />}
                onClick={onApplyFilter}
                disabled={loadingMeters || savingConfirm}
              />
            </Flex>
            <div className="mt-12 flex max-h-[480px] flex-col gap-8 overflow-auto pr-4">
              {loadingMeters ? (
                <div className="rounded-radius-m border border-color-300 p-12 text-14 text-color-700">
                  Đang tải danh sách công tơ...
                </div>
              ) : filteredMeters.length === K_SIZE_0 ? (
                <div className="rounded-radius-m border border-color-300 p-12 text-14 text-color-700">
                  Không tìm thấy công tơ phù hợp.
                </div>
              ) : (
                filteredMeters.map((meter) => (
                  <MeterListItem
                    key={meter.id}
                    meter={meter}
                    selected={meter.id === selectedMeterId}
                    onSelect={() => onSelectMeterWithUnsavedCheck(meter.id)}
                  />
                ))
              )}
            </div>
          </aside>

          <div className="min-h-[520px] rounded-radius-l border border-color-300 bg-color-50 p-12 tablet:min-h-0">
            {loadingMeters || loadingDetail ? (
              <div className="flex min-h-[460px] items-center justify-center rounded-radius-m border border-dashed border-color-300 text-14 text-color-700">
                Đang tải kỳ ghi chỉ số...
              </div>
            ) : detailLoadError ? (
              <div className="flex min-h-[460px] flex-col items-center justify-center gap-12 rounded-radius-m border border-dashed border-color-300 px-16 text-center text-14 text-color-700">
                <p role="alert">{detailLoadError}</p>
                <ButtonBase type="ghost" customContent="Tải lại" onClick={onApplyFilter} />
              </div>
            ) : selectedMeter ? (
              <>
                <Flex
                  justify={isFeederScope ? 'space-between' : 'start'}
                  align="center"
                  gap={K_SIZE_8}
                  wrap
                >
                  <TextBase
                    classNames="title4 !text-color-900"
                    text={isFeederScope ? 'Thông tin lộ' : 'Nhập chỉ số công tơ'}
                  />
                  {isFeederScope ? (
                    <MeterStatus status={selectedMeter.status} />
                  ) : (
                    <span className="rounded-radius-m bg-link-700 px-12 py-4 text-14 font-semibold text-color-50">
                      {selectedMeter.meterCode}
                    </span>
                  )}
                </Flex>

                <div
                  className={`mt-12 grid grid-cols-4 mobile:grid-cols-2 ${
                    isFeederScope
                      ? 'gap-12'
                      : 'gap-y-12 rounded-radius-m border border-color-300 py-12'
                  }`}
                >
                  <InfoBox
                    grouped={!isFeederScope}
                    label={isFeederScope ? 'Mã lộ' : 'Mã khách hàng'}
                    value={
                      <span className="text-primary-700">
                        {(isFeederScope
                          ? selectedFeederCode
                          : selectedMeter.customerCode || selectedCustomer?.customerCode) ||
                          NULL_VALUE}
                      </span>
                    }
                  />
                  <InfoBox
                    grouped={!isFeederScope}
                    label={isFeederScope ? 'Tên lộ' : 'Tên khách hàng'}
                    value={
                      <span className="text-primary-700">
                        {(isFeederScope
                          ? selectedFeederName
                          : selectedMeter.customerName || selectedCustomer?.fullName) || NULL_VALUE}
                      </span>
                    }
                  />
                  <InfoBox
                    grouped={!isFeederScope}
                    label="Địa chỉ"
                    value={selectedMeter.address || selectedCustomer?.address}
                  />
                  <InfoBox
                    grouped={!isFeederScope}
                    label="Hệ số nhân"
                    value={formatNumber(selectedMeter.multiplier)}
                  />
                </div>

                {isFeederScope && (
                  <>
                    <div className="mt-16">
                      <TextBase
                        classNames="sub-title4 mb-8 !text-color-900"
                        text="Nhập chỉ số theo công tơ"
                      />
                      <div className="overflow-x-auto rounded-radius-m border border-color-300">
                        <table className="w-full min-w-[820px] border-collapse bg-color-50 text-14">
                          <thead>
                            <tr className="border-b border-color-300 bg-color-100 text-left text-13 font-semibold text-color-800">
                              <th className="w-[170px] px-12 py-[10px]">TOU</th>
                              <th className="w-[130px] px-12 py-[10px] text-right">Chỉ số cũ</th>
                              <th className="w-[150px] px-12 py-[10px] text-right">
                                Chỉ số mới <span className="text-error-600">*</span>
                              </th>
                              <th className="w-[150px] px-12 py-[10px] text-right">
                                Sản lượng thô (kWh)
                              </th>
                              <th className="w-[120px] px-12 py-[10px] text-right">Hệ số nhân</th>
                              <th className="w-[160px] px-12 py-[10px] text-right">
                                Sản lượng quy đổi (kWh)
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedMeter.registers.map((register) => {
                              const rawKwh = getRegisterUsage(register);
                              const adjustedKwh =
                                rawKwh === undefined ? undefined : rawKwh * register.multiplier;
                              const invalid = rawKwh !== undefined && rawKwh < K_SIZE_0;

                              return (
                                <tr key={register.id} className="border-b border-color-200">
                                  <td className="px-12 py-8 font-semibold text-color-900">
                                    {register.label}
                                  </td>
                                  <td className="px-12 py-8">
                                    <Input
                                      className="text-right"
                                      value={formatNumber(register.oldIndex)}
                                      disabled
                                    />
                                  </td>
                                  <td className="px-12 py-8">
                                    <Input
                                      className="text-right"
                                      status={invalid ? 'error' : undefined}
                                      value={formatDecimalInputWithCommas(register.newIndex)}
                                      inputMode="decimal"
                                      placeholder="Nhập chỉ số"
                                      disabled={isSelectedMeterConfirmed}
                                      onChange={(event) =>
                                        onChangeRegister(
                                          selectedMeter.id,
                                          register.id,
                                          formatDecimalInputWithCommas(event.target.value)
                                        )
                                      }
                                    />
                                  </td>
                                  <td className="px-12 py-8">
                                    <Input
                                      className="text-right"
                                      value={rawKwh === undefined ? '' : formatNumber(rawKwh)}
                                      disabled
                                    />
                                  </td>
                                  <td className="px-12 py-8">
                                    <Input
                                      className="text-right"
                                      value={formatNumber(register.multiplier)}
                                      disabled
                                    />
                                  </td>
                                  <td className="px-12 py-8">
                                    <Input
                                      className="text-right"
                                      value={
                                        adjustedKwh === undefined ? '' : formatNumber(adjustedKwh)
                                      }
                                      disabled
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {selectedMeterMetrics.hasInvalidReading && (
                      <div className="mt-8 rounded-radius-m border border-error-200 bg-error-50 px-12 py-8 text-13 font-semibold text-error-600">
                        Chỉ số mới không được nhỏ hơn chỉ số cũ. Vui lòng kiểm tra lại trước khi
                        lưu.
                      </div>
                    )}

                    <div className="mt-12 grid grid-cols-[minmax(180px,1fr)_minmax(180px,1fr)_minmax(180px,1fr)_minmax(220px,1.2fr)] gap-12 desktop:grid-cols-2 mobile:grid-cols-1">
                      <div className="rounded-radius-m border border-color-300 bg-color-50 p-12">
                        <TextBase
                          classNames="caption1 !text-color-700"
                          text="Tổng sản lượng quy đổi (kWh)"
                        />
                        <TextBase
                          classNames="title4 mt-8 !text-primary-700"
                          text={`${formatNumber(selectedMeterMetrics.totalAdjustedKwh)} kWh`}
                        />
                        <TextBase
                          classNames="caption1 mt-4 !text-color-700"
                          text={selectedMeter.registers
                            .map((register) => formatNumber(getRegisterUsage(register) || K_SIZE_0))
                            .join(' + ')}
                        />
                      </div>
                      <div className="rounded-radius-m border border-color-300 bg-color-50 p-12">
                        <TextBase classNames="caption1 !text-color-700">
                          Chỉ số hữu công (kWh) {requiredMark}
                        </TextBase>
                        <Input
                          className="mt-8"
                          value={formatNumber(selectedMeterMetrics.effectiveIndex)}
                          readOnly
                        />
                        {selectedMeterMetrics.canSave ? (
                          <div className="mt-8 flex items-start gap-4 text-12 font-semibold leading-16 text-success-700">
                            <CheckCircleOutlined className="mt-[1px] text-12" />
                            <span>
                              Hợp lệ: Tổng TOU x Hệ số nhân ={' '}
                              {formatNumber(selectedMeterMetrics.totalAdjustedKwh)} kWh (
                              {formatNumber(selectedMeterMetrics.effectiveIndex)} -{' '}
                              {formatNumber(selectedMeterMetrics.oldEffectiveIndex)} ={' '}
                              {formatNumber(selectedMeterMetrics.totalRawKwh)})
                            </span>
                          </div>
                        ) : (
                          <div className="mt-8 text-12 font-semibold leading-16 text-color-700">
                            Nhập đủ chỉ số TOU để tính chỉ số hữu công.
                          </div>
                        )}
                      </div>
                      <div className="rounded-radius-m border border-color-300 bg-color-50 p-12">
                        <TextBase
                          classNames="caption1 !text-color-700"
                          text="Chỉ số vô công (kVArh)"
                        />
                        <Input
                          className="mt-8"
                          value={formatDecimalInputWithCommas(selectedMeter.reactiveIndex)}
                          inputMode="decimal"
                          placeholder="Nhập chỉ số"
                          disabled={isSelectedMeterConfirmed}
                          onChange={(event) =>
                            onChangeReactiveIndex(
                              selectedMeter.id,
                              formatDecimalInputWithCommas(event.target.value)
                            )
                          }
                        />
                        <TextBase
                          classNames="caption1 mt-12 !text-color-700"
                          text="Ghi chú (nếu có)"
                        />
                        <Input
                          className="mt-8"
                          value={selectedMeter.note}
                          placeholder="Nhập ghi chú..."
                          disabled={isSelectedMeterConfirmed}
                          onChange={(event) => onChangeNote(selectedMeter.id, event.target.value)}
                        />
                      </div>
                    </div>
                  </>
                )}

                <div
                  className={
                    isFeederScope
                      ? 'mt-12'
                      : 'mt-16 grid grid-cols-[1.1fr_1fr] gap-12 mobile:grid-cols-1'
                  }
                >
                  {!isFeederScope && (
                    <>
                      <div className="overflow-hidden rounded-radius-m border border-color-300">
                        <table className="w-full table-fixed border-collapse text-left text-14">
                          <thead className="bg-link-50 text-color-900">
                            <tr>
                              <th scope="col" className="px-16 py-12">
                                TOU
                              </th>
                              <th scope="col" className="px-16 py-12">
                                Chỉ số mới {requiredMark}
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedMeter.registers.map((register) => (
                              <tr key={register.id} className="border-t border-color-200">
                                <th scope="row" className="px-16 py-8 font-semibold">
                                  {register.label}
                                </th>
                                <td className="px-16 py-8">
                                  <Input
                                    aria-label={`Chỉ số mới ${register.label}`}
                                    value={register.newIndex}
                                    inputMode="decimal"
                                    placeholder="Nhập chỉ số"
                                    disabled={readingFieldsDisabled}
                                    onChange={(event) =>
                                      onChangeRegister(
                                        selectedMeter.id,
                                        register.id,
                                        formatDecimalInputWithCommas(event.target.value)
                                      )
                                    }
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="flex flex-col justify-between gap-16 rounded-radius-m border border-color-300 p-16">
                        <div>
                          <label htmlFor="manual-active-index" className="text-14">
                            Chỉ số hữu công (kWh) {requiredMark}
                          </label>
                          <Input
                            id="manual-active-index"
                            className="mt-4 !bg-color-100"
                            value={formatNumberValueWithCommas(manualActiveEnergyIndex, {
                              maximumFractionDigits: 20
                            })}
                            readOnly
                          />
                          <p className="mt-4 text-13 text-color-700">
                            Nhập đủ chỉ số TOU để tính chỉ số hữu công.
                          </p>
                        </div>
                        <div>
                          <label htmlFor="manual-reactive-index" className="text-14">
                            Chỉ số vô công (kVArh)
                          </label>
                          <Input
                            id="manual-reactive-index"
                            className="mt-4"
                            value={selectedMeter.reactiveIndex}
                            inputMode="decimal"
                            placeholder="Nhập chỉ số"
                            disabled={readingFieldsDisabled}
                            onChange={(event) =>
                              onChangeReactiveIndex(
                                selectedMeter.id,
                                formatDecimalInputWithCommas(event.target.value)
                              )
                            }
                          />
                        </div>
                      </div>
                      <div className="rounded-radius-m border border-color-300 p-12">
                        <label htmlFor="manual-reading-note" className="text-14 font-semibold">
                          Ghi chú (nếu có)
                        </label>
                        <Input.TextArea
                          id="manual-reading-note"
                          className="mt-8"
                          rows={4}
                          value={selectedMeter.note}
                          placeholder="Nhập ghi chú..."
                          disabled={readingFieldsDisabled}
                          onChange={(event) => onChangeNote(selectedMeter.id, event.target.value)}
                        />
                      </div>
                    </>
                  )}
                  <div className="rounded-radius-m border border-color-300 bg-color-50 p-12">
                    <TextBase
                      classNames="sub-title4 !text-color-900"
                      text={`Ảnh chụp công tơ (${photoCount}/${maxPhotoCount})`}
                    />
                    {photoCount > 0 && (
                      <div className="mt-8 flex max-w-full flex-wrap items-center gap-8">
                        {selectedMeter.uploadedPhotos.map((photo) => (
                          <div
                            key={`uploaded-${photo.id}`}
                            className="relative size-[54px] overflow-hidden rounded-radius-m border border-color-300 bg-color-50"
                          >
                            {photo.previewUrl ? (
                              <Image
                                src={photo.previewUrl}
                                alt={photo.fileName || 'Ảnh công tơ'}
                                preview
                                rootClassName="w-full"
                                className="!h-[54px] !w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full items-center justify-center px-4 text-center text-10 text-color-700">
                                {photo.fileName || 'Ảnh'}
                              </div>
                            )}
                            <button
                              type="button"
                              className="absolute right-0 top-0 flex size-16 items-center justify-center rounded-[50%] bg-color-50 text-11 font-bold text-color-800 hover:text-error-600"
                              aria-label="Xóa ảnh đã tải lên"
                              disabled={readingFieldsDisabled}
                              onClick={() => onRemoveUploadedPhoto(selectedMeter.id, photo.id)}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                        {selectedMeter.pendingPhotos.map((photo) => (
                          <div
                            key={`pending-${photo.uid}`}
                            className="relative size-[54px] overflow-hidden rounded-radius-m border border-pending-300 bg-pending-50"
                          >
                            <Image
                              src={photo.previewUrl}
                              alt={photo.name}
                              preview
                              rootClassName="w-full"
                              className="!h-[54px] !w-full object-cover"
                            />
                            <button
                              type="button"
                              className="absolute right-0 top-0 flex size-16 items-center justify-center rounded-[50%] bg-color-50 text-11 font-bold text-color-800 hover:text-error-600"
                              aria-label="Bỏ ảnh đã chọn"
                              disabled={savingConfirm || isSelectedMeterConfirmed}
                              onClick={() => onRemovePendingPhoto(selectedMeter.id, photo.uid)}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    {(isFeederScope || !isSelectedMeterWaitingConfirmed) && (
                      <Upload.Dragger
                        className="mt-8 block [&_.ant-upload-drag]:!border-color-400 [&_.ant-upload-drag]:!bg-link-50"
                        multiple
                        showUploadList={false}
                        accept="image/jpeg,image/png"
                        disabled={readingFieldsDisabled || photoCount >= maxPhotoCount}
                        beforeUpload={(file, files) => {
                          if (file === files[0]) onSelectPhotos(selectedMeter.id, files);
                          return Upload.LIST_IGNORE;
                        }}
                      >
                        <CloudUploadOutlined className="text-[28px] text-link-700" />
                        <p className="mt-4 text-14">
                          Kéo thả ảnh hoặc{' '}
                          <span className="font-semibold text-link-700">Chọn ảnh</span>
                        </p>
                        <p className="mt-4 text-13 text-color-700">JPG, PNG</p>
                      </Upload.Dragger>
                    )}
                  </div>
                </div>

                <Flex justify="end" gap={K_SIZE_8} className="mt-12 mobile:w-full mobile:flex-col">
                  <ButtonBase
                    type="ghost"
                    customContent={
                      <div className="flex items-center gap-8">
                        <DeleteOutlined />
                        <span>Xóa chỉ số</span>
                      </div>
                    }
                    onClick={onClearSelectedMeter}
                    disabled={readingFieldsDisabled || loadingMeters}
                    classNames={`min-w-[120px] mobile:flex-1 mobile:justify-center ${
                      isFeederScope ? '' : '!text-error-600 disabled:!opacity-l'
                    }`}
                  />
                  {!isFeederScope && (
                    <ButtonBase
                      type="ghost"
                      customContent="Lưu nháp"
                      disabled={saveDisabled || !canSaveManualDraft}
                      onClick={() => onSave('DRAFT')}
                      classNames="min-w-[120px] mobile:flex-1 mobile:justify-center"
                    />
                  )}
                  <ButtonBase
                    type="primary"
                    customContent={
                      <div className="flex items-center gap-8">
                        <CheckCircleOutlined />
                        <span>{savingConfirm ? 'Đang lưu...' : 'Xác nhận và Lưu'}</span>
                      </div>
                    }
                    disabled={saveDisabled}
                    onClick={() => onSave('SAVED')}
                    classNames={`min-w-[120px] mobile:flex-1 mobile:justify-center ${
                      isFeederScope
                        ? ''
                        : '!border-link-700 !bg-link-700 !bg-none !text-color-50 hover:!bg-link-800 disabled:!opacity-l'
                    }`}
                  />
                </Flex>
              </>
            ) : (
              <div className="flex min-h-[460px] items-center justify-center rounded-radius-m border border-dashed border-color-300 text-14 text-color-700">
                {isFeederScope
                  ? 'Chọn hoặc tìm kiếm lộ để nhập chỉ số công tơ.'
                  : 'Chọn hoặc tìm kiếm khách hàng để nhập chỉ số công tơ.'}
              </div>
            )}
          </div>
        </div>
      </section>
    </PageWithBreadcrumb>
  );
};

export default ManualMeterReadingScreen;
