import { useMemo } from "react";
import PropTypes from "prop-types";
import {
  LuRefreshCw,
  LuCheck,
  LuTriangleAlert,
  LuCircleAlert,
  LuInfo,
  LuArrowRight,
  LuArrowLeft,
  LuUsers,
  LuColumns3,
} from "react-icons/lu";
import { validateMapping, resolveFieldValue, autoMapFields } from "../../../utils/fieldMappingHelper";

export default function DataMapper({
  fields = [],
  dataset,
  mapping = {},
  onMappingChange,
  onBack,
  onContinue,
  eventName = "",
  eventDate = "",
}) {
  const columns = dataset?.columns || [];
  const previewRows = dataset?.previewRows || [];
  const totalRows = dataset?.totalRows || 0;
  const duplicates = dataset?.duplicates || [];
  const emptyRowsSkipped = dataset?.emptyRowsSkipped || 0;

  // Real-time validation
  const validation = useMemo(() => {
    return validateMapping(fields, mapping);
  }, [fields, mapping]);

  const handleFieldChange = (variable, columnKey) => {
    const rawVar = String(variable).replace(/^\{\{|\}\}$/g, "").trim();
    onMappingChange({
      ...mapping,
      [rawVar]: columnKey,
    });
  };

  const handleResetAutoMap = () => {
    if (columns.length > 0) {
      const fresh = autoMapFields(fields, columns);
      onMappingChange(fresh);
    }
  };

  return (
    <div className="data-mapper-wrapper">
      <div className="dm-header">
        <div>
          <span className="cw-section-kicker">Step 3 of 5 · Field Mapping</span>
          <h3>Map Certificate Variables to Columns</h3>
          <p>
            Verify that each certificate placeholder maps to the right column in your spreadsheet.
            Columns are matched automatically where names align.
          </p>
        </div>
        <button
          type="button"
          className="cw-btn cw-btn--secondary"
          onClick={handleResetAutoMap}
          title="Reset mappings and re-run automatic header detection"
        >
          <LuRefreshCw aria-hidden="true" />
          <span>Re-run Auto-Map</span>
        </button>
      </div>

      {/* Ingestion & Validation Metrics Banner */}
      <div className="dm-metrics-container">
        <div className="dm-metric-pill dm-metric-pill--participants">
          <LuUsers className="dm-pill-icon" aria-hidden="true" />
          <span>{totalRows} recipients found</span>
        </div>

        <div className="dm-metric-pill dm-metric-pill--columns">
          <LuColumns3 className="dm-pill-icon" aria-hidden="true" />
          <span>{columns.length} columns detected</span>
        </div>

        {validation.isValid ? (
          <div className="dm-metric-pill dm-metric-pill--success">
            <LuCheck className="dm-pill-icon" aria-hidden="true" />
            <span>All required fields mapped</span>
          </div>
        ) : (
          <div className="dm-metric-pill dm-metric-pill--warning">
            <LuTriangleAlert className="dm-pill-icon" aria-hidden="true" />
            <span>{validation.unmappedFields.length} unmapped field(s)</span>
          </div>
        )}
      </div>

      {/* Duplicate / Empty Row Intelligence Warnings */}
      {duplicates.length > 0 && (
        <div className="cw-alert cw-alert--warning" role="alert">
          <LuTriangleAlert className="cw-alert-icon" aria-hidden="true" />
          <div className="cw-alert-body">
            <strong>Notice: {duplicates.length} duplicate record(s) detected.</strong>
            <span>
              e.g. {duplicates[0].reason}
              {duplicates.length > 1 && ` and ${duplicates.length - 1} more.`}
            </span>
          </div>
        </div>
      )}

      {emptyRowsSkipped > 0 && (
        <div className="cw-alert cw-alert--info">
          <LuInfo className="cw-alert-icon" aria-hidden="true" />
          <div className="cw-alert-body">
            <span>Automatically skipped {emptyRowsSkipped} completely empty row(s).</span>
          </div>
        </div>
      )}

      {/* Validation Gate Errors Banner */}
      {!validation.isValid && (
        <div className="cw-alert cw-alert--error dm-validation-alert" role="alert">
          <LuCircleAlert className="cw-alert-icon" aria-hidden="true" />
          <div className="dm-validation-content">
            <strong>Required fields are missing column mappings:</strong>
            <ul className="dm-errors-list">
              {validation.errors.map((errMsg, idx) => (
                <li key={idx} className="dm-error-item">
                  <strong>{errMsg}</strong>
                </li>
              ))}
            </ul>
            <p className="dm-error-hint">
              Select the matching spreadsheet column below before proceeding to live preview.
            </p>
          </div>
        </div>
      )}

      {/* Variable Mapping Table */}
      <div className="dm-mapping-card">
        <div className="dm-card-header">
          <h4>Field Mapping Matrix</h4>
          <span className="dm-subtext">
            {fields.length} dynamic field(s) in certificate template
          </span>
        </div>

        <div className="dm-table-wrap">
          <table className="dm-mapping-table">
            <thead>
              <tr>
                <th>Certificate Variable</th>
                <th style={{ width: "40px", textAlign: "center" }} aria-hidden="true" />
                <th>Spreadsheet Column</th>
                <th>Sample Value (Row 1)</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {fields.map((field) => {
                const rawVar = String(field.variable || "").replace(/^\{\{|\}\}$/g, "").trim();
                const currentMapped = mapping[rawVar] || "";
                const isMapped = currentMapped && currentMapped !== "__none__";
                const isRequired = field.required !== false;
                const sampleRow = previewRows[0] || {};
                const resolvedSample = isMapped
                  ? resolveFieldValue(field, mapping, sampleRow, {
                      eventName,
                      eventDate,
                      rowIndex: 0,
                    })
                  : "";

                return (
                  <tr key={field.id} className={!isMapped && isRequired ? "row-unmapped" : ""}>
                    {/* Certificate Variable */}
                    <td className="dm-cell-var">
                      <div className="dm-var-badge">
                        <code>{field.variable}</code>
                      </div>
                      <span className="dm-var-label">{field.label}</span>
                      {isRequired && <span className="dm-required-tag">Required</span>}
                    </td>

                    {/* Arrow */}
                    <td className="dm-cell-arrow" aria-hidden="true">
                      <LuArrowRight />
                    </td>

                    {/* Spreadsheet Column Dropdown */}
                    <td className="dm-cell-select">
                      <select
                        className={`dm-select ${!isMapped && isRequired ? "dm-select--error" : ""}`}
                        value={currentMapped}
                        onChange={(e) => handleFieldChange(field.variable, e.target.value)}
                        aria-label={`Map column for ${field.variable}`}
                      >
                        <option value="">-- Select Spreadsheet Column --</option>
                        <optgroup label="Spreadsheet Columns">
                          {columns.map((col) => (
                            <option key={col} value={col}>
                              {col}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Special Values">
                          {rawVar.toLowerCase().includes("id") && (
                            <option value="__auto_id__">
                              Auto-generate Certificate IDs (ABH-0001)
                            </option>
                          )}
                          <option value="__fixed_event__">Use Event Name</option>
                          <option value="__fixed_date__">Use Event Date</option>
                          <option value="__none__">Leave Blank / None</option>
                        </optgroup>
                      </select>
                    </td>

                    {/* Sample Value from Row 1 */}
                    <td className="dm-cell-sample">
                      {isMapped ? (
                        <span className="dm-sample-val" title={resolvedSample}>
                          {resolvedSample || <em className="dm-empty-val">(empty in row 1)</em>}
                        </span>
                      ) : (
                        <span className="dm-sample-unmapped">Unmapped</span>
                      )}
                    </td>

                    {/* Status indicator */}
                    <td className="dm-cell-status">
                      {isMapped ? (
                        <span className="dm-status-tag dm-status-tag--mapped">
                          <LuCheck aria-hidden="true" /> Mapped
                        </span>
                      ) : isRequired ? (
                        <span className="dm-status-tag dm-status-tag--missing">
                          <LuTriangleAlert aria-hidden="true" /> Required
                        </span>
                      ) : (
                        <span className="dm-status-tag dm-status-tag--optional">
                          Optional
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preview First Several Rows Table */}
      <div className="dm-preview-card">
        <div className="dm-card-header">
          <h4>Spreadsheet Data Preview (First {previewRows.length} Rows)</h4>
          <span className="dm-subtext">Total {totalRows} recipient rows parsed</span>
        </div>

        <div className="dm-preview-table-wrap">
          <table className="dm-preview-table">
            <thead>
              <tr>
                <th style={{ width: "50px" }}>#</th>
                {columns.map((col) => (
                  <th key={col}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row, rIdx) => (
                <tr key={rIdx}>
                  <td className="dm-row-index">{rIdx + 1}</td>
                  {columns.map((col) => (
                    <td key={col} className="dm-preview-cell">
                      {row[col] || <span className="dm-empty-dash">—</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Step Footer Navigation */}
      <div className="cw-step-footer">
        <button
          type="button"
          className="cw-btn cw-btn--secondary"
          onClick={onBack}
        >
          <LuArrowLeft aria-hidden="true" />
          <span>Back to Designer</span>
        </button>

        <button
          type="button"
          className="cw-btn cw-btn--primary"
          disabled={!validation.isValid}
          onClick={onContinue}
          title={
            validation.isValid
              ? "Continue to Certificate Live Preview"
              : `Cannot continue: ${validation.errors.join("; ")}`
          }
        >
          <span>Next: Live Preview</span>
          <LuArrowRight aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

DataMapper.propTypes = {
  fields: PropTypes.array.isRequired,
  dataset: PropTypes.object.isRequired,
  mapping: PropTypes.object.isRequired,
  onMappingChange: PropTypes.func.isRequired,
  onBack: PropTypes.func.isRequired,
  onContinue: PropTypes.func.isRequired,
  eventName: PropTypes.string,
  eventDate: PropTypes.string,
};
