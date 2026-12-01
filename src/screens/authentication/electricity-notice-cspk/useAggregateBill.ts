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
 * thành dòng "chờ xuất tổng hợp" (1 dòng = 1 công tơ × 1 kỳ to) có checkbox; chỉ chọn các dòng cùng
 * kỳ to, bấm xuất → BE gộp mọi kỳ nhỏ của tháng thành 1 giấy báo / công tơ.
 */
export default function useAggregateBill(
  filterApplied: BillFilter,
  currentPage: number,
  onCreated: () => void
) {
  const [candidates, setCandidates] = useState<AggregateCandidate[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Lọc trạng thái xác nhận / thanh toán chỉ áp cho giấy báo đã lập → khi đang lọc thì ẩn dòng chờ.
  const onlyBills = Boolean(filterApplied.status || filterApplied.payStatus);

  const loadCandidates = useCallback(async () => {
    setSelectedKeys([]);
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

  const selectedCandidates = useMemo(
    () => candidates.filter((candidate) => selectedKeys.includes(candidateKey(candidate))),
    [candidates, selectedKeys]
  );

  const onChangeSelection = useCallback(
    (keys: string[]) => {
      const periodCodes = new Set(
        candidates
          .filter((candidate) => keys.includes(candidateKey(candidate)))
          .map((candidate) => candidate.periodCode)
      );
      if (periodCodes.size > K_SIZE_1) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: 'Chỉ được chọn các kỳ thuộc cùng 1 kỳ to (tháng) để xuất thông báo gộp'
        });
        return;
      }
      setSelectedKeys(keys);
    },
    [candidates]
  );

  const onSubmit = useCallback(async () => {
    if (!selectedCandidates.length) {
      showToast({ type: TYPE_TOAST.ERROR, content: 'Vui lòng tick ít nhất 1 dòng chờ xuất' });
      return;
    }
    const periodCode = selectedCandidates[0].periodCode;
    setSubmitting(true);
    const response = await billServices.createAggregateBills({
      periodCode,
      meterNumbers: selectedCandidates.map((candidate) => candidate.meterNumber)
    });
    setSubmitting(false);
    if (!isSuccess(response)) {
      showToast({
        type: TYPE_TOAST.ERROR,
        content: getErrorMessage(response, 'Xuất hóa đơn tổng hợp thất bại')
      });
      return;
    }
    showToast({
      type: TYPE_TOAST.SUCCESS,
      content: `Đã xuất ${
        response.data?.length || selectedCandidates.length
      } giấy báo tổng hợp kỳ ${periodCode}`
    });
    loadCandidates();
    onCreated();
  }, [loadCandidates, onCreated, selectedCandidates]);

  return {
    candidateRows,
    selectedKeys,
    selectedCount: selectedCandidates.length,
    loading,
    submitting,
    onChangeSelection,
    onSubmit
  };
}
