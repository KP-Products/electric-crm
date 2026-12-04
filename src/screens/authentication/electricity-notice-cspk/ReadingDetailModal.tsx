import { K_SIZE_0, NULL_VALUE } from '@constant';
import { Empty, Modal, Spin } from 'antd';
import AppTable from 'components/table';
import { ReadingPeriodDetail } from 'model/manual-meter-reading';
import { useEffect, useState } from 'react';
import manualMeterReadingServices from 'services/manual-meter-reading-services';
import { displayDateFromServer } from 'utils/date';
import { formatNumberValueWithCommas } from 'utils/number-input';

/** Kỳ cần xem: theo id kỳ con, hoặc mọi kỳ con của công tơ trong 1 kỳ tổng (giấy báo tổng hợp). */
export interface ReadingDetailTarget {
  title: string;
  meterNumber: string;
  periodCode: string;
  periodIds?: number[];
}

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Nháp',
  SAVED: 'Đã lưu',
  CONFIRMED: 'Đã duyệt',
  REJECTED: 'Từ chối'
};

const TOU_ORDER = ['BT', 'CD', 'TD'];

const num = (value?: number | null) =>
  value === undefined || value === null ? NULL_VALUE : formatNumberValueWithCommas(value);

const columns = [
  { title: 'Khung giờ', dataIndex: 'tou', key: 'tou', width: 90 },
  {
    title: 'Chỉ số cũ',
    dataIndex: 'oldIndex',
    key: 'oldIndex',
    align: 'right',
    render: num
  },
  {
    title: 'Chỉ số mới',
    dataIndex: 'newIndex',
    key: 'newIndex',
    align: 'right',
    render: num
  },
  {
    title: 'Sản lượng (kWh)',
    dataIndex: 'energyAdjusted',
    key: 'energyAdjusted',
    align: 'right',
    render: num
  }
];

const ReadingDetailModal = ({
  target,
  onClose
}: {
  target: ReadingDetailTarget | null;
  onClose: () => void;
}) => {
  const [loading, setLoading] = useState(false);
  const [details, setDetails] = useState<ReadingPeriodDetail[]>([]);

  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setDetails([]);
      const search = await manualMeterReadingServices.searchReadingPeriods({
        page: K_SIZE_0,
        size: 50,
        meterNumber: target.meterNumber,
        periodCode: target.periodCode
      });
      const periods = (search?.data?.items || []).filter(
        (period) => !target.periodIds || target.periodIds.includes(period.id)
      );
      const loaded = await Promise.all(
        periods.map((period) => manualMeterReadingServices.getReadingPeriod({ id: period.id }))
      );
      if (cancelled) return;
      setDetails(
        loaded
          .map((response) => response?.data)
          .filter((detail): detail is ReadingPeriodDetail => Boolean(detail?.period))
          .sort((a, b) => Number(a.period?.periodNo || 0) - Number(b.period?.periodNo || 0))
      );
      setLoading(false);
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [target]);

  return (
    <Modal
      title={target?.title}
      open={Boolean(target)}
      onCancel={onClose}
      footer={null}
      width={720}
    >
      <Spin spinning={loading}>
        {!loading && !details.length && <Empty description="Không tìm thấy kỳ chỉ số" />}
        <div className="grid gap-16">
          {details.map(({ period, readings }) => (
            <div key={period?.id}>
              <div className="mb-8 font-semibold">
                {period?.periodCode} - Kỳ {period?.periodNo}:{' '}
                {displayDateFromServer(period?.periodFrom || '')} -{' '}
                {displayDateFromServer(period?.periodTo || '')} (
                {STATUS_LABEL[period?.status || ''] || period?.status})
              </div>
              {readings?.length ? (
                <AppTable
                  rootClassName="w-full"
                  rowKey="tou"
                  pagination={false}
                  columns={columns as any}
                  dataSource={[...readings].sort(
                    (a, b) => TOU_ORDER.indexOf(a.tou) - TOU_ORDER.indexOf(b.tou)
                  )}
                />
              ) : (
                <div className="text-error-600">Chưa có chỉ số BT/CD/TD</div>
              )}
            </div>
          ))}
        </div>
      </Spin>
    </Modal>
  );
};

export default ReadingDetailModal;
