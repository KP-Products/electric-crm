import { K_SIZE_1 } from '@constant';
import { showToast } from 'components/toast';
import { TYPE_TOAST } from 'components/toast/type';
import { AggregateCandidate, AggregateSubPeriod, Bill } from 'model/bill';
import { ErrorBase } from 'model/common';
import { useCallback, useEffect, useMemo, useState } from 'react';
import billServices from 'services/bill-services';
import { BillFilter } from './useElectricityNoticeCspk';

/**
 * 1 dòng của bảng giấy báo: giấy báo đã lập, hoặc 1 kỳ con của kỳ tổng đang chờ xuất tổng hợp
 * (có candidate + subPeriod).
 */
export interface NoticeRow extends Partial<Bill> {
  rowKey: string;
  candidate?: AggregateCandidate;
  subPeriod?: AggregateSubPeriod;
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
 * Xuất hóa đơn tổng hợp ngay trên bảng giấy báo: công tơ chế độ TONG_HOP đã ghi chỉ số hiện thành
 * các dòng chờ (mỗi kỳ con 1 dòng); tick đủ các kỳ con rồi bấm "Xuất theo kỳ tổng" → BE gộp thành 1
 * giấy báo cho công tơ đó.
 */
export default function useAggregateBill(
  filterApplied: BillFilter,
  currentPage: number,
  onCreated: () => void
) {
  const [candidates, setCandidates] = useState<AggregateCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [exportingKey, setExportingKey] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  // Lọc trạng thái xác nhận / thanh toán chỉ áp cho giấy báo đã lập → khi đang lọc thì ẩn dòng chờ.
  const onlyBills = Boolean(filterApplied.status || filterApplied.payStatus);

  const loadCandidates = useCallback(async (): Promise<AggregateCandidate[] | null> => {
    setSelectedKeys([]);
    if (onlyBills) {
      setCandidates([]);
      return [];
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
      return null;
    }
    const meterKeyword = filterApplied.meterNumber.trim().toLowerCase();
    const filtered = response.data.filter(
      (candidate) =>
        (!filterApplied.customerId || String(candidate.customerId) === filterApplied.customerId) &&
        (!meterKeyword || candidate.meterNumber.toLowerCase().includes(meterKeyword))
    );
    setCandidates(filtered);
    return filtered;
  }, [filterApplied, onlyBills]);

  useEffect(() => {
    loadCandidates();
  }, [loadCandidates]);

  // Mỗi kỳ con 1 dòng (03/2027 - Kỳ 1, 03/2027 - Kỳ 2...) để xem chỉ số từng kỳ rồi tick xuất gộp.
  const candidateRows = useMemo<NoticeRow[]>(
    () =>
      currentPage === K_SIZE_1
        ? candidates.flatMap((candidate) =>
            (candidate.periods?.length
              ? candidate.periods
              : candidate.periodNos.map((periodNo) => ({ id: 0, periodNo }))
            ).map((subPeriod) => ({
              rowKey: `${candidateKey(candidate)}-${subPeriod.periodNo}`,
              candidate,
              subPeriod,
              periodCode: candidate.periodCode,
              meterNumber: candidate.meterNumber,
              customerCode: candidate.customerCode,
              customerName: candidate.customerName,
              address: candidate.address
            }))
          )
        : [],
    [candidates, currentPage]
  );

  const selectedRows = useMemo(
    () => candidateRows.filter((row) => selectedKeys.includes(row.rowKey)),
    [candidateRows, selectedKeys]
  );

  /**
   * Xuất gộp các kỳ con đã tick. Trước khi gọi xuất, tải lại dữ liệu mới nhất rồi kiểm từng kỳ tổng:
   * phải tick đủ mọi kỳ con, các kỳ đã ghi xong, có chỉ số, liền ngày và nối tiếp kỳ trước. Sai 1
   * nhóm là cảnh báo và không xuất nhóm nào.
   */
  const onExportSelected = useCallback(async () => {
    if (!selectedRows.length) return;
    const picked = new Map<string, Set<number>>();
    selectedRows.forEach((row) => {
      if (!row.candidate || !row.subPeriod) return;
      const key = candidateKey(row.candidate);
      picked.set(key, (picked.get(key) || new Set()).add(row.subPeriod.periodNo));
    });
    setExportingKey('selected');
    const fresh = await loadCandidates();
    if (!fresh) {
      setExportingKey('');
      return;
    }
    const problems: string[] = [];
    const groups: AggregateCandidate[] = [];
    picked.forEach((periodNos, key) => {
      const candidate = fresh.find((item) => candidateKey(item) === key);
      if (!candidate) {
        problems.push(`${key.replace('agg-', '')}: dữ liệu đã thay đổi, tải lại màn hình`);
        return;
      }
      const label = `${candidate.meterNumber} kỳ ${candidate.periodCode}`;
      const missing = candidate.periodNos.filter((periodNo) => !periodNos.has(periodNo));
      if (missing.length) {
        problems.push(`${label}: chưa tick Kỳ ${missing.join(', ')}`);
      } else if (candidate.blocker) {
        problems.push(`${label}: ${candidate.blocker}`);
      } else {
        groups.push(candidate);
      }
    });
    if (problems.length) {
      setExportingKey('');
      showToast({ type: TYPE_TOAST.WARNING, content: `Không xuất được: ${problems.join('; ')}` });
      return;
    }
    // API gộp theo 1 kỳ tổng → tick nhiều kỳ tổng thì gọi lần lượt từng kỳ.
    const byPeriod = new Map<string, string[]>();
    groups.forEach((candidate) =>
      byPeriod.set(candidate.periodCode, [
        ...(byPeriod.get(candidate.periodCode) || []),
        candidate.meterNumber
      ])
    );
    const failed: string[] = [];
    let created = 0;
    for (const [periodCode, meterNumbers] of byPeriod) {
      const response = await billServices.createAggregateBills({ periodCode, meterNumbers });
      if (isSuccess(response)) created += meterNumbers.length;
      else failed.push(`kỳ ${periodCode}: ${getErrorMessage(response)}`);
    }
    setExportingKey('');
    if (created) {
      showToast({ type: TYPE_TOAST.SUCCESS, content: `Đã xuất ${created} giấy báo tổng hợp` });
    }
    if (failed.length) {
      showToast({ type: TYPE_TOAST.ERROR, content: `Xuất thất bại ${failed.join('; ')}` });
    }
    loadCandidates();
    if (created) onCreated();
  }, [loadCandidates, onCreated, selectedRows]);

  return {
    candidateRows,
    loading,
    exporting: Boolean(exportingKey),
    selectedKeys,
    onChangeSelection: setSelectedKeys,
    selectedCount: selectedRows.length,
    onExportSelected
  };
}
