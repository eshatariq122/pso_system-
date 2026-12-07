import { useState } from 'react';
import { downloadReport } from '../api';

// Two buttons that download the report you are looking at, as an Excel file or a PDF.
//   <DownloadButtons report="performance" params={{ from, to }} />
export default function DownloadButtons({ report, params = {} }) {
  const [busy, setBusy] = useState(null); // 'xlsx' | 'pdf' | null
  const [error, setError] = useState('');

  const download = async (format) => {
    setBusy(format);
    setError('');
    try {
      await downloadReport(report, format, params);
    } catch (err) {
      setError(err.message || 'Could not download the report');
    } finally {
      setBusy(null);
    }
  };

  return (
    <span className="download-buttons" style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <button className="chip" onClick={() => download('xlsx')} disabled={busy !== null} title="Download as an Excel file">
        {busy === 'xlsx' ? 'Preparing...' : '⬇ Excel'}
      </button>
      <button className="chip" onClick={() => download('pdf')} disabled={busy !== null} title="Download as a PDF">
        {busy === 'pdf' ? 'Preparing...' : '⬇ PDF'}
      </button>
      {error && <span className="muted small" style={{ color: '#b3382c' }}>⚠️ {error}</span>}
    </span>
  );
}
