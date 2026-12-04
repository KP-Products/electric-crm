'use client';

import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  DownloadOutlined,
  EyeOutlined,
  FilePdfOutlined,
  MergeCellsOutlined,
  MoreOutlined,
  SearchOutlined
} from '@ant-design/icons';
import { DEFAULT_PAGE_SIZE, K_SIZE_0, K_SIZE_1, NULL_VALUE } from '@constant';
import { Dropdown, Flex, Modal, Spin, Tooltip } from 'antd';
import ButtonBase from 'components/button';
import { AppDatePicker } from 'components/date-picker';
import { AppSelect } from 'components/select';
import Status, { KIND_STATUS, TYPE_STATUS } from 'components/status';
import AppTable from 'components/table';
import AppPagination from 'components/table/pagination';
import { TextBase } from 'components/text';
import { AppTextField } from 'components/text-field';
import { showToast } from 'components/toast';
import { TYPE_TOAST } from 'components/toast/type';
import { ROUTES } from 'config/routes';
import dayjs from 'dayjs';
import PageWithBreadcrumb from 'layout/AppLayout/PageWithBreadcumb';
import { AGGREGATE_PERIOD_NO, Bill, BillDetailItem, BillPayStatus, BillStatus } from 'model/bill';
import { useCallback, useMemo, useState } from 'react';
import { displayDateFromServer } from 'utils/date';
import { formatNumberValueWithCommas } from 'utils/number-input';
import ReadingDetailModal, { ReadingDetailTarget } from './ReadingDetailModal';
import useAggregateBill, { NoticeRow } from './useAggregateBill';
import useElectricityNoticeCspk from './useElectricityNoticeCspk';

const STATUS_OPTIONS = [
  { value: '', label: 'Tất cả' },
  { value: 'CHO_DUYET', label: 'Chờ duyệt' },
  { value: 'CONFIRMED', label: 'Đã xác nhận' },
  { value: 'REJECTED', label: 'Đã từ chối' }
];

const PAY_STATUS_OPTIONS = [
  { value: '', label: 'Tất cả' },
  { value: 'UNPAID', label: 'Chưa thanh toán' },
  { value: 'PAID', label: 'Đã thanh toán' }
];

const VOLTAGE_LEVEL_OPTIONS = [
  { value: 'HA_AP', label: 'Hạ áp' },
  { value: 'TRUNG_AP', label: 'Trung áp' },
  { value: 'CAO_AP', label: 'Cao áp' }
];

const getBillStatusMeta = (status?: string) => {
  const normalizedStatus = status?.trim().toUpperCase();
  if (['CONFIRMED', 'XAC_NHAN', 'DA_XAC_NHAN'].includes(normalizedStatus || '')) {
    return { label: 'Đã xác nhận', type: TYPE_STATUS.SUCCESS };
  }
  if (normalizedStatus === 'CHO_DUYET') {
    return { label: 'Chờ duyệt', type: TYPE_STATUS.PENDING };
  }
  if (normalizedStatus === 'REJECTED') {
    return { label: 'Đã từ chối', type: TYPE_STATUS.ERROR };
  }
  return { label: status || NULL_VALUE, type: TYPE_STATUS.DEFAULT };
};

const getPayStatusMeta = (status?: string) => {
  if (status === 'PAID') return { label: 'Đã thanh toán', type: TYPE_STATUS.SUCCESS };
  if (status === 'UNPAID') return { label: 'Chưa thanh toán', type: TYPE_STATUS.PENDING };
  return { label: status || NULL_VALUE, type: TYPE_STATUS.DEFAULT };
};

const formatNumber = (value?: number | string) => {
  if (value === undefined || value === null || value === '') return NULL_VALUE;
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? formatNumberValueWithCommas(numberValue) : String(value);
};

/**
 * "11/2026", "11/2026 - Tổng hợp" (giấy báo gộp cả kỳ tổng) hoặc "11/2026 - Kỳ 1" (1 kỳ con đang
 * chờ xuất tổng hợp).
 */
const formatBillPeriod = (bill?: Partial<Bill> & Pick<NoticeRow, 'subPeriod'>) => {
  if (!bill?.periodCode) return NULL_VALUE;
  if (bill.subPeriod) return `${bill.periodCode} - Kỳ ${bill.subPeriod.periodNo}`;
  return bill.periodNo === AGGREGATE_PERIOD_NO ? `${bill.periodCode} - Tổng hợp` : bill.periodCode;
};

const formatMoney = (value?: number) =>
  value === undefined ? NULL_VALUE : `${formatNumber(value)} đ`;

const ElectricityNoticeCspkScreen = () => {
  const {
    filter,
    filterApplied,
    bills,
    total,
    loading,
    actionLoading,
    currentPage,
    pagination,
    detail,
    detailOpen,
    customerOptions,
    customerLoading,
    onChangeFilter,
    onApplyFilter,
    onResetFilter,
    onCreateBill,
    onOpenDetail,
    onCloseDetail,
    onConfirmBill,
    onRejectBill,
    onExportNotice,
    onExportHaAp,
    refresh
  } = useElectricityNoticeCspk();
  const aggregateBill = useAggregateBill(filterApplied, currentPage, refresh);
  const [createOpen, setCreateOpen] = useState(false);
  const [periodId, setPeriodId] = useState('');
  const [voltageLevel, setVoltageLevel] = useState('TRUNG_AP');
  const [vatRate, setVatRate] = useState('8');
  const [billToReject, setBillToReject] = useState<Bill | null>(null);
  const [readingTarget, setReadingTarget] = useState<ReadingDetailTarget | null>(null);

  // Dòng kỳ con: xem đúng kỳ đó; giấy báo tổng hợp: mọi kỳ con của kỳ tổng; giấy báo theo kỳ: kỳ của nó.
  const onViewReadings = useCallback((row: NoticeRow) => {
    if (!row.meterNumber || !row.periodCode) return;
    const periodIds = row.subPeriod?.id
      ? [row.subPeriod.id]
      : row.periodNo !== AGGREGATE_PERIOD_NO && row.periodId
        ? [row.periodId]
        : undefined;
    setReadingTarget({
      title: `Chỉ số công tơ ${row.meterNumber} - ${formatBillPeriod(row)}`,
      meterNumber: row.meterNumber,
      periodCode: row.periodCode,
      periodIds
    });
  }, []);

  const onConfirmReject = useCallback(async () => {
    if (!billToReject) return;
    const rejected = await onRejectBill(billToReject);
    if (rejected) setBillToReject(null);
  }, [billToReject, onRejectBill]);

  const onSubmitCreate = useCallback(async () => {
    const parsedPeriodId = Number(periodId);
    const parsedVatRate = Number(vatRate);
    if (!Number.isInteger(parsedPeriodId) || parsedPeriodId <= K_SIZE_0) {
      showToast({ type: TYPE_TOAST.ERROR, content: 'Vui lòng nhập ID kỳ ghi chỉ số hợp lệ' });
      return;
    }
    if (!voltageLevel) {
      showToast({ type: TYPE_TOAST.ERROR, content: 'Vui lòng chọn cấp điện áp' });
      return;
    }
    if (vatRate && (!Number.isFinite(parsedVatRate) || parsedVatRate < K_SIZE_0)) {
      showToast({ type: TYPE_TOAST.ERROR, content: 'Thuế suất VAT không hợp lệ' });
      return;
    }

    const created = await onCreateBill({
      periodId: parsedPeriodId,
      voltageLevel,
      vatRate: vatRate ? parsedVatRate : undefined
    });
    if (created) {
      setCreateOpen(false);
      setPeriodId('');
    }
  }, [onCreateBill, periodId, vatRate, voltageLevel]);

  const columns = useMemo<any[]>(
    () => [
      {
        title: 'STT',
        key: 'index',
        align: 'center',
        width: 72,
        render: (_: unknown, row: NoticeRow) =>
          row.candidate
            ? ''
            : (currentPage - K_SIZE_1) * DEFAULT_PAGE_SIZE +
              bills.findIndex((bill) => bill.id === row.id) +
              K_SIZE_1
      },
      {
        title: 'Kỳ tính tiền',
        dataIndex: 'periodCode',
        key: 'periodCode',
        width: 180,
        render: (_: string, row: NoticeRow) =>
          row.subPeriod?.periodFrom ? (
            <div>
              <div>{formatBillPeriod(row)}</div>
              <div className="text-12 text-color-600">
                {displayDateFromServer(row.subPeriod.periodFrom)} -{' '}
                {displayDateFromServer(row.subPeriod.periodTo || '')}
              </div>
            </div>
          ) : (
            formatBillPeriod(row)
          )
      },
      {
        title: 'Chi tiết chỉ số',
        key: 'readings',
        width: 130,
        align: 'center',
        render: (_: unknown, row: NoticeRow) => (
          <button
            type="button"
            className="cursor-pointer font-semibold text-link-600 hover:underline"
            onClick={() => onViewReadings(row)}
          >
            Xem
          </button>
        )
      },
      {
        title: 'Số công tơ',
        dataIndex: 'meterNumber',
        key: 'meterNumber',
        width: 155,
        render: (value: string) => value || NULL_VALUE
      },
      {
        title: 'Mã / Tên khách hàng',
        key: 'customer',
        width: 200,
        render: (_: unknown, row: Bill) =>
          [row.customerCode, row.customerName].filter(Boolean).join(' - ') || NULL_VALUE
      },
      {
        title: 'Địa chỉ',
        dataIndex: 'address',
        key: 'address',
        width: 200,
        render: (value: string) => value || NULL_VALUE
      },
      {
        title: 'Điện năng (kWh)',
        dataIndex: 'totalKwh',
        key: 'totalKwh',
        align: 'right',
        width: 155,
        render: (value: number) => formatNumber(value)
      },
      {
        title: 'Điện năng CSPK',
        dataIndex: 'totalKwhReactive',
        key: 'totalKwhReactive',
        align: 'right',
        width: 155,
        render: (value: string) => formatNumber(value)
      },
      {
        title: 'Tiền điện',
        dataIndex: 'totalAmount',
        key: 'totalAmount',
        align: 'right',
        width: 155,
        render: (value: number) => formatMoney(value)
      },
      {
        title: 'Tiền CSPK',
        dataIndex: 'totalAmountReactive',
        key: 'totalAmountReactive',
        align: 'right',
        width: 155,
        render: (value: number) => formatMoney(value)
      },
      {
        title: 'Trạng thái xác nhận',
        dataIndex: 'status',
        key: 'status',
        width: 165,
        render: (status: BillStatus, row: NoticeRow) => {
          if (row.candidate) {
            // Lý do chặn dài -> để trong tooltip, nhãn ngắn giữ dòng thấp như các dòng khác.
            return row.candidate.blocker ? (
              <Tooltip title={row.candidate.blocker}>
                <span>
                  <Status
                    type={TYPE_STATUS.ERROR}
                    kind={KIND_STATUS.SECONDARY}
                    content="Chưa xuất được"
                  />
                </span>
              </Tooltip>
            ) : (
              <Status
                type={TYPE_STATUS.PENDING}
                kind={KIND_STATUS.SECONDARY}
                content="Chờ xuất tổng hợp"
              />
            );
          }
          const meta = getBillStatusMeta(status);
          return <Status type={meta.type} kind={KIND_STATUS.SECONDARY} content={meta.label} />;
        }
      },
      {
        title: 'Thanh toán',
        dataIndex: 'payStatus',
        key: 'payStatus',
        width: 145,
        render: (status: BillPayStatus, row: NoticeRow) => {
          if (row.candidate) return NULL_VALUE;
          const meta = getPayStatusMeta(status);
          return <Status type={meta.type} kind={KIND_STATUS.SECONDARY} content={meta.label} />;
        }
      },
      {
        title: 'Thao tác',
        key: 'action',
        fixed: 'right',
        align: 'center',
        render: (_: unknown, bill: Bill & NoticeRow) =>
          bill.candidate ? (
            NULL_VALUE
          ) : (
            <Flex justify="center">
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [
                    {
                      key: 'detail',
                      icon: <EyeOutlined className="text-color-700" />,
                      label: 'Xem chi tiết hóa đơn',
                      onClick: () => onOpenDetail(bill)
                    },
                    // Giấy báo đã từ chối không duyệt thẳng được: lưu lại số liệu rồi lập lại.
                    ...(bill.status !== 'CONFIRMED' && bill.status !== 'REJECTED'
                      ? [
                          {
                            key: 'confirm',
                            icon: <CheckCircleOutlined className="text-success-600" />,
                            label: 'Xác nhận hóa đơn và gửi email',
                            onClick: () => onConfirmBill(bill)
                          }
                        ]
                      : []),
                    ...(bill.status === 'CHO_DUYET'
                      ? [
                          {
                            key: 'reject',
                            icon: <CloseCircleOutlined className="text-error-500" />,
                            label: 'Từ chối hóa đơn',
                            onClick: () => setBillToReject(bill)
                          }
                        ]
                      : []),
                    {
                      key: 'export-electricity',
                      icon: <FilePdfOutlined className="text-error-500" />,
                      label: 'Xuất thông báo tiền điện PDF',
                      onClick: () => onExportNotice(bill, 'DIEN')
                    },
                    {
                      key: 'export-cspk',
                      icon: <DownloadOutlined className="text-primary-600" />,
                      label: 'Xuất thông báo tiền CSPK PDF',
                      onClick: () => onExportNotice(bill, 'CSPK')
                    },
                    {
                      key: 'export-ha-ap',
                      icon: <DownloadOutlined className="text-primary-600" />,
                      label: 'Xuất BB hạ áp',
                      onClick: () => onExportHaAp(bill)
                    }
                  ]
                }}
              >
                <button
                  type="button"
                  className="cursor-pointer rounded px-8 py-4 text-color-700 hover:bg-color-100 hover:text-primary-600"
                  aria-label="Mở thao tác hóa đơn"
                >
                  <MoreOutlined />
                </button>
              </Dropdown>
            </Flex>
          )
      }
    ],
    [bills, currentPage, onConfirmBill, onExportHaAp, onExportNotice, onOpenDetail, onViewReadings]
  );

  const breadcrumbList = [
    { title: 'Chỉ số - Hoá đơn' },
    { title: 'Quản lý giấy báo tiền điện CSPK', key: ROUTES.ELECTRICITY_NOTICE_CSPK }
  ];

  return (
    <PageWithBreadcrumb breadcrumbList={breadcrumbList}>
      <section>
        <Flex
          justify="space-between"
          align="center"
          gap={8}
          className="mobile:flex-col mobile:items-start"
        >
          <TextBase classNames="title4" text="Quản lý Giấy báo tiền điện CSPK" />
          {/*<ButtonBase*/}
          {/*  type="primary"*/}
          {/*  customContent={*/}
          {/*    <span className="flex items-center gap-8">*/}
          {/*      <PlusOutlined />*/}
          {/*      Tạo kỳ tính tiền mới*/}
          {/*    </span>*/}
          {/*  }*/}
          {/*  onClick={() => setCreateOpen(true)}*/}
          {/*  classNames="mobile:w-full mobile:justify-center"*/}
          {/*/>*/}
        </Flex>

        <div className="mt-16 rounded-radius-l border border-color-300 bg-color-50 p-16">
          <div className="grid grid-cols-4 gap-12 desktop:grid-cols-2 tablet:grid-cols-2 mobile:grid-cols-1">
            <AppDatePicker
              name="periodCode"
              label="Kỳ tính toán"
              placeholder="MM/YYYY"
              wrapperClassName="w-full"
              datePickerClassName="w-full"
              picker="month"
              format="MM/YYYY"
              value={filter.periodCode ? dayjs(filter.periodCode, 'MM/YYYY') : null}
              onChange={(value) => onChangeFilter('periodCode', value?.format('MM/YYYY') || '')}
            />
            <AppSelect
              name="customerId"
              label="Mã khách hàng"
              placeholder="Chọn mã khách hàng"
              value={filter.customerId}
              options={[{ value: '', label: 'Tất cả' }, ...customerOptions]}
              isLoading={customerLoading}
              onSelectOption={({ key }) => onChangeFilter('customerId', String(key))}
            />
            <AppTextField
              name="meterNumber"
              label="Số công tơ"
              placeholder="Nhập số công tơ"
              value={filter.meterNumber}
              onChange={(event) => onChangeFilter('meterNumber', event.target.value)}
              onPressEnter={onApplyFilter}
            />
            <AppSelect
              name="payStatus"
              label="Trạng thái thanh toán"
              options={PAY_STATUS_OPTIONS}
              value={filter.payStatus}
              onSelectOption={({ key }) => onChangeFilter('payStatus', String(key))}
            />
            <AppSelect
              name="status"
              label="Trạng thái xác nhận"
              options={STATUS_OPTIONS}
              value={filter.status}
              onSelectOption={({ key }) => onChangeFilter('status', String(key))}
            />
          </div>
          <Flex justify="end" gap={8} className="mt-16 mobile:w-full">
            <ButtonBase
              type="ghost"
              customContent="Xoá bộ lọc"
              onClick={onResetFilter}
              classNames="mobile:flex-1 mobile:justify-center"
            />
            <ButtonBase
              type="primary"
              customContent={
                <span className="flex items-center gap-8">
                  <SearchOutlined />
                  Tìm kiếm
                </span>
              }
              onClick={onApplyFilter}
              classNames="mobile:flex-1 mobile:justify-center"
            />
          </Flex>
        </div>

        <div className="mt-16 rounded-radius-l border border-color-300 bg-color-50 p-16">
          {aggregateBill.candidateRows.length > K_SIZE_0 && (
            <Flex justify="space-between" align="center" gap={8} className="mb-12 min-h-32">
              <TextBase
                classNames="body3 !text-color-700"
                text="Tick đủ các kỳ con của kỳ tổng (đủ 30 ngày) rồi bấm Xuất theo kỳ tổng."
              />
              {aggregateBill.selectedCount > K_SIZE_0 && (
                <ButtonBase
                  type="primary"
                  size={32}
                  disabled={aggregateBill.exporting}
                  classNames="whitespace-nowrap !px-12"
                  customContent={
                    <span className="flex items-center gap-8">
                      <MergeCellsOutlined />
                      Xuất theo kỳ tổng ({aggregateBill.selectedCount})
                    </span>
                  }
                  onClick={aggregateBill.onExportSelected}
                />
              )}
            </Flex>
          )}
          <Spin
            spinning={loading || actionLoading || aggregateBill.loading || aggregateBill.exporting}
          >
            <AppTable
              rootClassName="w-full"
              scroll={{ x: 'max-content' }}
              dataSource={[
                ...aggregateBill.candidateRows,
                ...bills.map((bill): NoticeRow => ({ ...bill, rowKey: `bill-${bill.id}` }))
              ]}
              columns={columns}
              rowKey={(record: any) => record.rowKey}
              pagination={false}
              // Ô tick chỉ có ở kỳ con của công tơ xuất tổng hợp; trang không có dòng nào như vậy thì
              // bỏ hẳn cột tick.
              rowSelection={
                aggregateBill.candidateRows.length > K_SIZE_0
                  ? {
                      selectedRowKeys: aggregateBill.selectedKeys,
                      hideSelectAll: true,
                      onChange: (keys) => aggregateBill.onChangeSelection(keys.map(String)),
                      getCheckboxProps: (record) => ({
                        disabled: !(record as NoticeRow).candidate
                      }),
                      renderCell: (_checked, record, _index, node) =>
                        (record as NoticeRow).candidate ? node : null
                    }
                  : undefined
              }
            />
          </Spin>
          <AppPagination currentPage={currentPage} total={total} pagination={pagination} />
        </div>
      </section>

      <ReadingDetailModal target={readingTarget} onClose={() => setReadingTarget(null)} />

      <Modal
        title="Tạo kỳ tính tiền mới"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        footer={
          <Flex justify="end" gap={8}>
            <ButtonBase
              type="ghost"
              customContent="Huỷ"
              disabled={actionLoading}
              onClick={() => setCreateOpen(false)}
            />
            <ButtonBase
              type="primary"
              customContent="Tính hóa đơn"
              disabled={actionLoading}
              onClick={onSubmitCreate}
            />
          </Flex>
        }
      >
        <div className="grid gap-16 pt-8">
          <Tooltip title="API chưa hỗ trợ tra cứu các kỳ ghi đủ điều kiện tính hóa đơn.">
            <div>
              <AppTextField
                name="periodId"
                label="ID kỳ ghi chỉ số"
                placeholder="Nhập ID kỳ ghi"
                value={periodId}
                onlyNumber
                caption="Nhập ID kỳ ghi do API chưa có chức năng tra cứu kỳ đủ điều kiện"
                onChange={(event) => setPeriodId(event.target.value)}
              />
            </div>
          </Tooltip>
          <AppSelect
            name="voltageLevel"
            label="Cấp điện áp"
            options={VOLTAGE_LEVEL_OPTIONS}
            value={voltageLevel}
            onSelectOption={({ key }) => setVoltageLevel(String(key))}
          />
          <AppTextField
            name="vatRate"
            label="Thuế suất VAT (%)"
            value={vatRate}
            allowDecimal
            onlyNumber
            onChange={(event) => setVatRate(event.target.value)}
          />
        </div>
      </Modal>

      <Modal
        title="Từ chối hóa đơn"
        open={Boolean(billToReject)}
        centered
        onCancel={() => setBillToReject(null)}
        footer={
          <Flex justify="end" gap={8}>
            <ButtonBase
              type="ghost"
              customContent="Hủy"
              disabled={actionLoading}
              onClick={() => setBillToReject(null)}
            />
            <ButtonBase
              type="primary"
              customContent="Từ chối"
              disabled={actionLoading}
              onClick={onConfirmReject}
            />
          </Flex>
        }
      >
        <p>
          Bạn có chắc chắn muốn từ chối hóa đơn của Khách hàng <b>{billToReject?.customerName}</b>{' '}
          Kỳ <b>{billToReject?.periodCode}</b>?
        </p>
      </Modal>

      <Modal
        title={`Chi tiết hóa đơn ${detail?.bill?.invoiceNo || detail?.bill?.meterNumber || ''}`}
        open={detailOpen}
        footer={null}
        onCancel={onCloseDetail}
        width={920}
      >
        <div className="mb-16 grid grid-cols-3 gap-12 mobile:grid-cols-1">
          <div>
            <TextBase classNames="caption1 !text-color-700" text="Kỳ tính tiền" />
            <b>{formatBillPeriod(detail?.bill)}</b>
          </div>
          <div>
            <TextBase classNames="caption1 !text-color-700" text="Ngày thông báo" />
            <b>
              {detail?.bill?.noticeDate
                ? displayDateFromServer(detail.bill.noticeDate)
                : NULL_VALUE}
            </b>
          </div>
          <div>
            <TextBase classNames="caption1 !text-color-700" text="Hạn thanh toán" />
            <b>{detail?.bill?.dueDate ? displayDateFromServer(detail.bill.dueDate) : NULL_VALUE}</b>
          </div>
        </div>
        <div className="overflow-x-auto rounded-radius-m border border-color-300">
          <table className="w-full min-w-[760px] border-collapse text-14">
            <thead>
              <tr className="bg-color-100 text-left text-13 text-color-800">
                <th className="p-8">TOU</th>
                <th className="p-8 text-right">Chỉ số cũ</th>
                <th className="p-8 text-right">Chỉ số mới</th>
                <th className="p-8 text-right">Hệ số</th>
                <th className="p-8 text-right">kWh</th>
                <th className="p-8 text-right">Đơn giá</th>
                <th className="p-8 text-right">Thành tiền</th>
              </tr>
            </thead>
            <tbody>
              {(detail?.details || []).map((item: BillDetailItem) => (
                <tr key={item.id || item.tou} className="border-t border-color-200">
                  <td className="p-8">{item.tou || NULL_VALUE}</td>
                  <td className="p-8 text-right">{formatNumber(item.oldIndex)}</td>
                  <td className="p-8 text-right">{formatNumber(item.newIndex)}</td>
                  <td className="p-8 text-right">{formatNumber(item.multiplier)}</td>
                  <td className="p-8 text-right">{formatNumber(item.kwh)}</td>
                  <td className="p-8 text-right">{formatMoney(item.unitPrice)}</td>
                  <td className="p-8 text-right">{formatMoney(item.amount)}</td>
                </tr>
              ))}
              {!detail?.details?.length && (
                <tr>
                  <td colSpan={7} className="p-16 text-center text-color-700">
                    Chưa có dòng chi tiết
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Modal>
    </PageWithBreadcrumb>
  );
};

export default ElectricityNoticeCspkScreen;
