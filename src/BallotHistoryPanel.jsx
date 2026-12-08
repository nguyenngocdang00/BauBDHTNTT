import React from 'react';
import * as XLSX from 'xlsx';
import { ShieldCheck, Download, Search, History } from 'lucide-react';

export function BallotHistoryPanel({ isAdmin, elections, electionId, setElectionId, records, candidateNames, notify }) {
  const selectedElection = elections.find(item => item.id === electionId);

  // Logic deduplication
  const deduplicated = new Map();
  for (const record of records) {
    if (record.electionId !== electionId) continue;
    if (!record.candidateIds || record.candidateIds.length === 0) continue;

    const key = record.runoffId
      ? `${record.electionId}:runoff:${record.runoffId}:${record.voterId || ''}`
      : `${record.electionId}:round:${record.voterId || ''}:${record.round}`;
    const previous = deduplicated.get(key);
    if (!previous || (previous.legacy && !record.legacy)) deduplicated.set(key, record);
  }

  const rows = [...deduplicated.values()].sort((a, b) => (b.submittedAt?.toMillis?.() || 0) - (a.submittedAt?.toMillis?.() || 0));
  const formatDate = value => value?.toDate ? value.toDate().toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok' }) : '—';

  const [isExporting, setIsExporting] = React.useState(false);

  const downloadReport = async () => {
    if (isExporting || rows.length === 0) return;
    setIsExporting(true);
    try {
      // Create data with better headers
      const data = rows.map(item => ({
        'Cử tri': item.voterName || item.voterId,
        'Loại phiếu': `${item.type || ''} ${item.round || ''}`.trim(),
        'Thời điểm': formatDate(item.submittedAt),
        'Lựa chọn': (item.candidateIds || []).map(id => candidateNames[electionId]?.[id] || `ID ${id}`).join(', ')
      }));

      const ws = XLSX.utils.json_to_sheet(data);

      // Improve styling/width
      ws['!cols'] = [{ wch: 25 }, { wch: 15 }, { wch: 20 }, { wch: 50 }];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Lịch sử phiếu");

      const fileName = `lich-su-phieu-${electionId}-${new Date().toISOString().slice(0, 10)}.xlsx`;
      XLSX.writeFile(wb, fileName);

      notify('Đã xuất báo cáo thành công!');
    } catch (err) {
      console.error('Export error:', err);
      notify('Lỗi khi xuất file Excel.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <section className="panel results-panel">
      <div className="results-header">
        <div>
          <span className="banner-kicker">LỊCH SỬ PHỎNG VẤN PHIẾU</span>
          <h2>{isAdmin ? 'Rà soát chi tiết phiếu bầu' : 'Lịch sử phiếu đã gửi'}</h2>
          <p>{isAdmin ? 'Quản lý và xuất dữ liệu phiếu bầu để đối chiếu.' : 'Danh sách các phiếu bạn đã gửi trong hệ thống.'}</p>
        </div>
        {isAdmin && (
          <div className="results-header-actions">
            <select className="outline-button" value={electionId} onChange={event => setElectionId(event.target.value)}>
              <option value="">Chọn kỳ bầu cử</option>
              {elections.map(item => <option key={item.id} value={item.id}>{item.term || item.name}</option>)}
            </select>
            <button
              className={`primary-button ${isExporting ? 'disabled' : ''}`}
              onClick={downloadReport}
              disabled={isExporting}
            >
              <Download size={14}/>
              {isExporting ? 'Đang xuất...' : 'Xuất Excel'}
            </button>
          </div>
        )}
      </div>

      <div className="ballot-history-privacy">
        <ShieldCheck size={18} />
        <span>{isAdmin ? 'Dữ liệu phiếu bảo mật. Chỉ admin được xem danh tính người bỏ phiếu.' : 'Dữ liệu chỉ hiển thị các lựa chọn từ tài khoản của bạn.'}</span>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {isAdmin && <th>CỬ TRI</th>}
              <th>LOẠI PHIẾU</th>
              <th>THỜI GIAN</th>
              <th>LỰA CHỌN</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item, index) => {
              const selectedNames = (item.candidateIds || []).map(id => candidateNames[item.electionId]?.[id] || `Ứng viên (${id})`);
              return (
                <tr key={`${item.electionId}-${item.type}-${index}`}>
                  {isAdmin && <td><b>{item.voterName || item.voterId}</b></td>}
                  <td><span className="sector-chip">{item.type} {item.round}</span></td>
                  <td>{formatDate(item.submittedAt)}</td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      {selectedNames.map((name, i) => <span key={i} className="sector-chip" style={{ background: '#eaf1e8' }}>{name}</span>)}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <div className="empty-state">Chưa có dữ liệu phiếu bầu cho kỳ này.</div>}
      </div>
    </section>
  );
}
