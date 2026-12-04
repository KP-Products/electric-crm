import { K_SIZE_1 } from '@constant';
import { showToast } from 'components/toast';
import { TYPE_TOAST } from 'components/toast/type';
import { AggregateCandidate, Bill } from 'model/bill';
import { ErrorBase } from 'model/common';
import { useCallback, useEffect, useMemo, useState } from 'react';
import billServices from 'services/bill-services';
import { BillFilter } from './useElectricityNoticeCspk';

/** 1 dòng của bảng giấy báo: giấy báo đã lập, hoặc dòng "chờ xuất tổng hợp" (có candidate). */
export interface NoticeRow extends Partial<Bill> {
  rowKey: string;
  candidate?: AggregateCandidate;
}

const getErrorMessage = (error?: ErrorBase, fallback = 'Thao tác thất bại') =>
  error?.businessErrorMessage ||
  error?.systemErrorMessage ||
  error?.detailMessage ||
  error?.message ||
  fallback;

const isSuccess = (response?: ErrorBase & { codeStatus?: string; error?: unknown }) =>
  Boolean(response) &&
  !response?.businessErrorMessage &&
  !response?.systemErrorMessage &&
  !response?.detailMessage &&
  !response?.error &&
  ['', '0', 'ok', 'success', '200', '201'].includes(
    String(response?.codeStatus || '')
      .trim()
      .toLowerCase()
  );

const candidateKey = (candidate: AggregateCandidate) =>
  `agg-${candidate.meterNumber}-${candidate.periodCode}`;

/**
 * Xuất hóa đơn tổng hợp ngay trên bảng giấy báo: công tơ chế độ TONG_HOP đã ghi chỉ số được thêm
 * thành dòng "chờ xuất tổng hợp" (1 dòng = 1 công tơ × 1 kỳ tổng); bấm "Xuất hóa đơn theo kỳ tổng" ở
 * cột Thao tác của dòng → BE gộp mọi kỳ nhỏ của tháng thành 1 giấy báo cho công tơ đó.
 */
export default function useAggregateBill(
  filterApplied: BillFilter,
  currentPage: number,
  onCreated: () => void
) {
  const [candidates, setCandidates] = useState<AggregateCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [exportingKey, setExportingKey] = useState('');

  // Lọc trạng thái xác nhận / thanh toán chỉ áp cho giấy báo đã lập → khi đang lọc thì ẩn dòng chờ.
  const onlyBills = Boolean(filterApplied.status || filterApplied.payStatus);

  const loadCandidates = useCallback(async () => {
    if (onlyBills) {
      setCandidates([]);
      return;
    }
    setLoading(true);
    const response = await billServices.getAggregateCandidates({
      periodCode: filterApplied.periodCode || undefined
    });
    setLoading(false);
    if (!isSuccess(response) || !Array.isArray(response.data)) {
      setCandidates([]);
      showToast({
        type: TYPE_TOAST.ERROR,
        content: getErrorMessage(response, 'Tải danh sách chờ xuất tổng hợp thất bại')
      });
      return;
    }
    const meterKeyword = filterApplied.meterNumber.trim().toLowerCase();
    setCandidates(
      response.data.filter(
        (candidate) =>
          (!filterApplied.customerId ||
            String(candidate.customerId) === filterApplied.customerId) &&
          (!meterKeyword || candidate.meterNumber.toLowerCase().includes(meterKeyword))
      )
    );
  }, [filterApplied, onlyBills]);

  useEffect(() => {
    loadCandidates();
  }, [loadCandidates]);

  const candidateRows = useMemo<NoticeRow[]>(
    () =>
      currentPage === K_SIZE_1
        ? candidates.map((candidate) => ({
            rowKey: candidateKey(candidate),
            candidate,
            periodCode: candidate.periodCode,
            meterNumber: candidate.meterNumber,
            customerCode: candidate.customerCode,
            customerName: candidate.customerName,
            address: candidate.address
          }))
        : [],
    [candidates, currentPage]
  );

  /** Xuất 1 giấy báo tổng hợp cho đúng dòng chờ (1 công tơ × 1 kỳ tổng) từ cột Thao tác. */
  const onExport = useCallback(
    async (candidate: AggregateCandidate) => {
      if (candidate.blocker) {
        showToast({ type: TYPE_TOAST.WARNING, content: `Không xuất được: ${candidate.blocker}` });
        return;
      }
      setExportingKey(candidateKey(candidate));
      const response = await billServices.createAggregateBills({
        periodCode: candidate.periodCode,
        meterNumbers: [candidate.meterNumber]
      });
      setExportingKey('');
      if (!isSuccess(response)) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: getErrorMessage(response, 'Xuất hóa đơn theo kỳ tổng thất bại')
        });
        return;
      }
      showToast({
        type: TYPE_TOAST.SUCCESS,
        content: `Đã xuất giấy báo tổng hợp kỳ ${candidate.periodCode} cho công tơ ${candidate.meterNumber}`
      });
      loadCandidates();
      onCreated();
    },
    [loadCandidates, onCreated]
  );

  return {
    candidateRows,
    loading,
    exporting: Boolean(exportingKey),
    onExport
  };
}
