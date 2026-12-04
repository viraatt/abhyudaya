import { useState, useRef } from "react";
import PropTypes from "prop-types";
import {
  LuFileSpreadsheet,
  LuDownload,
  LuRefreshCw,
  LuCircleAlert,
  LuX,
  LuCloudUpload,
} from "react-icons/lu";
import { parseSpreadsheetFile } from "../../../utils/csvUtils";
import { useToast } from "../../components/Toast";

export default function DataUploader({
  dataset,
  onDataParsed,
  onClearData,
}) {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef(null);

  const handleFileProcess = async (file) => {
    if (!file) return;
    setLoading(true);
    setError("");

    try {
      const parsed = await parseSpreadsheetFile(file);
      onDataParsed(parsed);
      toast?.success?.(
        `Loaded ${parsed.totalRows || parsed.rows?.length || 0} recipient records from "${file.name}".`
      );
    } catch (err) {
      console.error("Spreadsheet parsing failed:", err);
      const errMsg = err.message || "Failed to read spreadsheet.";
      setError(errMsg);
      toast?.error?.(errMsg);
    } finally {
      setLoading(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileProcess(file);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    if (!dragOver) setDragOver(true);
  };

  const handleDragLeave = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setDragOver(false);
    }
  };

  const handleDownloadSampleCsv = (e) => {
    e.stopPropagation();
    const sampleHeaders = "Name,RollNo,Event,Position,Date,College\n";
    const sampleRows =
      "Ishan Shukla,230101,Abhyudaya 2026,Winner,09-09-2026,GLA University\nPriya Sharma,230102,Abhyudaya 2026,Runner Up,09-09-2026,GLA University\n";
    const blob = new Blob([sampleHeaders + sampleRows], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "sample_participant_data.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="data-uploader-section">
      {!dataset && (
        <div className="cw-section-header" style={{ marginBottom: "1rem" }}>
          <div>
            <span className="cw-section-kicker">Step 3 of 5 · Recipient Data</span>
            <h3 className="cw-section-title">Upload Recipient Data</h3>
            <p className="cw-section-desc">
              Import a CSV or Excel spreadsheet containing participant names, emails, or custom
              fields to populate every certificate automatically.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="cw-alert cw-alert--error" role="alert">
          <LuCircleAlert className="cw-alert-icon" aria-hidden="true" />
          <div className="cw-alert-body">
            <strong>Spreadsheet error</strong>
            <span>{error}</span>
          </div>
          <button
            type="button"
            className="cw-alert-close"
            onClick={() => setError("")}
            aria-label="Dismiss error"
          >
            <LuX aria-hidden="true" />
          </button>
        </div>
      )}

      {!dataset ? (
        <div
          className={`cw-dropzone ${dragOver ? "is-drag-over" : ""}`}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onClick={() => !loading && fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          aria-label="Upload participant data spreadsheet"
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFileProcess(file);
            }}
            disabled={loading}
          />

          {loading ? (
            <div className="cw-dropzone is-loading" style={{ border: "none", padding: 0, background: "transparent" }}>
              <div className="cw-spinner" />
              <h4 className="cw-dropzone-title">Reading spreadsheet...</h4>
              <p className="cw-dropzone-subtitle">
                Detecting columns, validating rows, and checking duplicates
              </p>
            </div>
          ) : (
            <>
              <div className="cw-dropzone-icon-wrap" aria-hidden="true">
                <LuFileSpreadsheet className="cw-dropzone-icon" />
              </div>

              <h4 className="cw-dropzone-title">Drop your recipient spreadsheet here</h4>
              <p className="cw-dropzone-subtitle">
                Drag and drop your CSV or Excel file, or browse your computer.
              </p>

              <div className="cw-dropzone-btn-row">
                <button
                  type="button"
                  className="cw-btn cw-btn--gold"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                >
                  <LuCloudUpload aria-hidden="true" />
                  <span>Browse Spreadsheet</span>
                </button>

                <button
                  type="button"
                  className="cw-btn cw-btn--secondary"
                  onClick={handleDownloadSampleCsv}
                  title="Download a formatted sample CSV file"
                >
                  <LuDownload aria-hidden="true" />
                  <span>Sample CSV</span>
                </button>
              </div>

              <div className="cw-format-badges" aria-label="Accepted spreadsheet formats">
                <span className="cw-format-badge">.CSV</span>
                <span className="cw-format-badge">.XLSX</span>
                <span className="cw-format-badge">.XLS</span>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="data-file-summary-card">
          <div className="data-file-info">
            <div className="cw-preview-icon-box" aria-hidden="true">
              <LuFileSpreadsheet />
            </div>
            <div>
              <h4 className="data-file-name">{dataset.fileName}</h4>
              <div className="data-file-meta-pills">
                <span className="data-pill data-pill--type">
                  {dataset.fileType.toUpperCase()}
                </span>
                <span className="data-pill data-pill--size">
                  {(dataset.fileSize / 1024).toFixed(1)} KB
                </span>
                <span className="data-pill data-pill--count">
                  {dataset.totalRows || dataset.rows?.length || 0} Recipients
                </span>
                <span className="data-pill data-pill--cols">
                  {dataset.columns?.length || 0} Columns
                </span>
              </div>
            </div>
          </div>

          <div className="data-file-actions">
            <button
              type="button"
              className="cw-btn cw-btn--secondary cw-btn--sm"
              onClick={handleDownloadSampleCsv}
            >
              <LuDownload aria-hidden="true" />
              <span>Sample CSV</span>
            </button>
            <button
              type="button"
              className="cw-btn cw-btn--danger-ghost cw-btn--sm"
              onClick={onClearData}
            >
              <LuRefreshCw aria-hidden="true" />
              <span>Change File</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

DataUploader.propTypes = {
  dataset: PropTypes.object,
  onDataParsed: PropTypes.func.isRequired,
  onClearData: PropTypes.func.isRequired,
};
