import { useState, useRef } from "react";
import PropTypes from "prop-types";
import {
  LuCloudUpload,
  LuFileImage,
  LuFileText,
  LuRefreshCw,
  LuTrash2,
  LuCircleCheck,
  LuCircleAlert,
  LuTriangleAlert,
  LuArrowRight,
  LuInfo,
  LuX,
  LuSparkles,
  LuCheck,
  LuCloud,
  LuMaximize2,
} from "react-icons/lu";
import { processTemplateFile, revokeTemplatePreview } from "../../../utils/pdfTemplateHelper";
import { uploadCertificateTemplate } from "../../../Firebase/certificateStorageService";
import { useToast } from "../../components/Toast";

const MAX_TEMPLATE_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
const ALLOWED_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "pdf"]);
const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
]);

function formatBytes(bytes) {
  if (!bytes || bytes === 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getAspectRatioLabel(w, h) {
  if (!w || !h) return "";
  const ratio = w / h;
  if (Math.abs(ratio - 1.778) < 0.05) return "16:9 Landscape";
  if (Math.abs(ratio - 1.414) < 0.05) return "A4 Landscape";
  if (Math.abs(ratio - 1.333) < 0.05) return "4:3 Standard";
  if (Math.abs(ratio - 0.707) < 0.05) return "A4 Portrait";
  return `${ratio.toFixed(2)}:1 Ratio`;
}

function validateTemplateCandidate(file) {
  if (!file) return "No file selected.";
  const ext = (file.name || "").split(".").pop()?.toLowerCase() || "";
  const mime = (file.type || "").toLowerCase();

  const hasValidExt = ALLOWED_EXTENSIONS.has(ext);
  const hasValidMime = mime && ALLOWED_MIME_TYPES.has(mime);

  if (!hasValidExt && !hasValidMime) {
    return `Unsupported file format${ext ? ` (.${ext})` : ""}. Please upload a PNG, JPG, JPEG, WEBP, or single-page PDF file.`;
  }

  if (file.size > MAX_TEMPLATE_FILE_SIZE_BYTES) {
    return `File is too large (${formatBytes(file.size)}). Maximum allowed template size is 25 MB.`;
  }

  if (file.size === 0) {
    return "The selected file appears to be empty.";
  }

  return null;
}

export default function TemplateUploader({
  template,
  onTemplateLoaded,
  onContinue,
  selectedEventId = "",
  selectedEvent = null,
  eventTemplates = [],
  onSelectExistingTemplate = () => {},
  templatesLoading = false,
  onRequireEvent,
}) {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState("");
  const [cloudSyncStatus, setCloudSyncStatus] = useState("idle"); // idle | syncing | synced | local
  const [error, setError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef(null);

  const handleFileSelect = async (file) => {
    if (!file) return;

    const validationMessage = validateTemplateCandidate(file);
    if (validationMessage) {
      setError(validationMessage);
      toast?.error?.(validationMessage);
      return;
    }

    setLoading(true);
    setError("");
    setUploadNotice("");
    setCloudSyncStatus("idle");

    try {
      // 1. Process template locally to determine dimensions and generate preview URL
      const processed = await processTemplateFile(file);

      // 2. Immediately notify parent component so designer/preview is instant
      const initialTemplateData = {
        name: file.name,
        fileType: processed.isPdf ? "pdf" : "image",
        format: processed.format,
        mimeType: processed.mimeType,
        fileSize: processed.fileSize || file.size,
        originalWidth: processed.originalWidth,
        originalHeight: processed.originalHeight,
        previewUrl: processed.previewUrl,
        storageUrl: processed.previewUrl,
        storagePath: "",
        blob: processed.blob || file,
        arrayBuffer: processed.arrayBuffer || null,
      };
      onTemplateLoaded(initialTemplateData);
      setUploadNotice(
        `Template "${file.name}" uploaded (${processed.originalWidth} × ${processed.originalHeight} px).`
      );
      setCloudSyncStatus("syncing");
      toast?.success?.("Template uploaded and ready for field placement.");

      // 3. Upload template asset to Firebase Storage asynchronously in background
      uploadCertificateTemplate(processed.blob || file, file.name)
        .then((storageResult) => {
          if (storageResult?.downloadURL) {
            onTemplateLoaded({
              ...initialTemplateData,
              storageUrl: storageResult.downloadURL,
              storagePath: storageResult.storagePath,
            });
            setCloudSyncStatus("synced");
          } else {
            setCloudSyncStatus("local");
          }
        })
        .catch((uploadErr) => {
          console.warn("Storage upload failed, continuing with local blob preview:", uploadErr);
          setCloudSyncStatus("local");
        });
    } catch (err) {
      console.error("Template load error:", err);
      const errMsg = err.message || "Failed to process template file.";
      setError(errMsg);
      toast?.error?.(errMsg);
    } finally {
      setLoading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleRemoveTemplate = (e) => {
    e.stopPropagation();
    if (template?.previewUrl) {
      revokeTemplatePreview(template.previewUrl);
    }
    onTemplateLoaded(null);
    setUploadNotice("");
    setCloudSyncStatus("idle");
    setError("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    toast?.info?.("Template removed.");
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileSelect(file);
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

  const handleBrowseClick = (e) => {
    e.stopPropagation();
    if (!loading) {
      fileInputRef.current?.click();
    }
  };

  return (
    <div className="cw-step-panel">
      {/* Section Header */}
      <div className="cw-section-header">
        <div>
          <span className="cw-section-kicker">Step 1 of 5 · Template</span>
          <h3 className="cw-section-title">Upload Certificate Template</h3>
          <p className="cw-section-desc">
            Start with your certificate design. We&apos;ll automatically position dynamic text and
            verification QR codes on top of your template.
          </p>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div className="cw-alert cw-alert--error" role="alert">
          <LuCircleAlert className="cw-alert-icon" aria-hidden="true" />
          <div className="cw-alert-body">
            <strong>Unable to load template</strong>
            <span>{error}</span>
          </div>
          <button
            type="button"
            className="cw-alert-close"
            onClick={() => setError("")}
            aria-label="Dismiss error"
            title="Dismiss error"
          >
            <LuX aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Event Selection Reminder */}
      {!selectedEventId && (
        <div className="cw-alert cw-alert--warning" role="alert">
          <LuTriangleAlert className="cw-alert-icon" aria-hidden="true" />
          <div className="cw-alert-body">
            <strong>Select an event to continue.</strong>
            <span>
              Choose an associated event in the toolbar above before advancing to field design and
              batch issuance.
            </span>
          </div>
          {onRequireEvent && (
            <button
              type="button"
              className="cw-alert-action"
              onClick={onRequireEvent}
            >
              Select Event
            </button>
          )}
        </div>
      )}

      {/* Upload Success Feedback */}
      {uploadNotice && template?.previewUrl && !error && (
        <div className="cw-alert cw-alert--success" role="status">
          <LuCircleCheck className="cw-alert-icon" aria-hidden="true" />
          <div className="cw-alert-body">
            <strong>Upload successful</strong>
            <span>{uploadNotice}</span>
          </div>
          {cloudSyncStatus === "synced" && (
            <span className="cw-sync-pill cw-sync-pill--ok">
              <LuCloud aria-hidden="true" /> Cloud Synced
            </span>
          )}
          {cloudSyncStatus === "syncing" && (
            <span className="cw-sync-pill cw-sync-pill--busy">
              Syncing...
            </span>
          )}
        </div>
      )}

      {/* Saved Event Templates (if available for selected event) */}
      {selectedEventId && (templatesLoading || eventTemplates.length > 0) && (
        <div className="cw-saved-templates">
          <div className="cw-saved-templates-header">
            <div className="cw-saved-templates-title">
              <LuSparkles className="cw-gold-icon" aria-hidden="true" />
              <h4>
                Saved Templates for{" "}
                <span>{selectedEvent?.title || "Selected Event"}</span>
              </h4>
            </div>
            <span className="cw-saved-count">
              {templatesLoading
                ? "Checking saved layouts..."
                : `${eventTemplates.length} template${eventTemplates.length === 1 ? "" : "s"}`}
            </span>
          </div>

          {!templatesLoading && eventTemplates.length > 0 && (
            <>
              <div className="cw-saved-grid">
                {eventTemplates.map((tpl) => {
                  const isCurrent = template?.id === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      className={`cw-saved-card ${isCurrent ? "is-active" : ""}`}
                      onClick={() => onSelectExistingTemplate(tpl)}
                    >
                      <div className="cw-saved-thumb">
                        {tpl.templateUrl ? (
                          <img src={tpl.templateUrl} alt={tpl.title || "Saved template"} />
                        ) : (
                          <LuFileImage className="cw-saved-thumb-icon" aria-hidden="true" />
                        )}
                        {isCurrent && (
                          <span className="cw-saved-active-tag">
                            <LuCheck aria-hidden="true" /> Active
                          </span>
                        )}
                      </div>
                      <div className="cw-saved-meta">
                        <strong title={tpl.title || "Untitled Template"}>
                          {tpl.title || "Untitled Template"}
                        </strong>
                        <span>
                          {tpl.originalWidth && tpl.originalHeight
                            ? `${tpl.originalWidth} × ${tpl.originalHeight} px`
                            : "Click to load layout"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="cw-or-divider" aria-hidden="true">
                <span>OR UPLOAD A NEW TEMPLATE DESIGN</span>
              </div>
            </>
          )}
        </div>
      )}

      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,.pdf,application/pdf,image/png,image/jpeg,image/webp"
        style={{ display: "none" }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFileSelect(file);
        }}
        disabled={loading}
      />

      {/* Main Upload / Preview Surface */}
      {loading ? (
        <div className="cw-dropzone is-loading" aria-busy="true">
          <div className="cw-spinner" />
          <h4 className="cw-dropzone-title">Processing certificate design...</h4>
          <p className="cw-dropzone-subtitle">
            Reading native resolution and preparing high-DPI preview
          </p>
        </div>
      ) : template?.previewUrl ? (
        <div className="cw-preview-card">
          <div className="cw-preview-stage">
            <img
              src={template.previewUrl}
              alt={template.name ? `Preview of ${template.name}` : "Uploaded Certificate Template"}
              className="cw-preview-img"
            />
          </div>

          <div className="cw-preview-details">
            <div className="cw-preview-file-info">
              <div className="cw-preview-icon-box" aria-hidden="true">
                {template.fileType === "pdf" ? <LuFileText /> : <LuFileImage />}
              </div>

              <div className="cw-preview-file-copy">
                <div className="cw-preview-filename-row">
                  <h4 className="cw-preview-filename" title={template.name || "Certificate Template"}>
                    {template.name || "Certificate Template"}
                  </h4>
                  <span className="cw-meta-pill cw-meta-pill--ready">
                    <LuCircleCheck aria-hidden="true" /> Ready
                  </span>
                </div>

                <div className="cw-preview-meta-pills">
                  <span className="cw-meta-pill">
                    {template.fileType === "pdf" ? "PDF Template" : "Image Template"}
                  </span>
                  {template.originalWidth && template.originalHeight && (
                    <span className="cw-meta-pill">
                      <LuMaximize2 aria-hidden="true" />
                      {template.originalWidth} × {template.originalHeight} px
                    </span>
                  )}
                  {template.originalWidth && template.originalHeight && (
                    <span className="cw-meta-pill">
                      {getAspectRatioLabel(template.originalWidth, template.originalHeight)}
                    </span>
                  )}
                  {template.fileSize > 0 && (
                    <span className="cw-meta-pill">{formatBytes(template.fileSize)}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="cw-preview-actions">
              <button
                type="button"
                className="cw-btn cw-btn--secondary"
                onClick={handleBrowseClick}
                title="Replace uploaded template with another file"
              >
                <LuRefreshCw aria-hidden="true" />
                <span>Replace</span>
              </button>
              <button
                type="button"
                className="cw-btn cw-btn--danger-ghost"
                onClick={handleRemoveTemplate}
                title="Remove uploaded template"
              >
                <LuTrash2 aria-hidden="true" />
                <span>Remove</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          className={`cw-dropzone ${dragOver ? "is-drag-over" : ""}`}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onClick={() => !loading && fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          aria-label="Drop your certificate design here or browse files"
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
        >
          <div className="cw-dropzone-icon-wrap" aria-hidden="true">
            <LuCloudUpload className="cw-dropzone-icon" />
          </div>

          <h4 className="cw-dropzone-title">Drop your certificate design here</h4>
          <p className="cw-dropzone-subtitle">
            Drag and drop your file or browse your computer.
          </p>

          <button
            type="button"
            className="cw-btn cw-btn--gold"
            onClick={handleBrowseClick}
          >
            <LuCloudUpload aria-hidden="true" />
            <span>Browse Files</span>
          </button>

          <div className="cw-format-badges" aria-label="Accepted file formats">
            <span className="cw-format-badge">PNG</span>
            <span className="cw-format-badge">JPG</span>
            <span className="cw-format-badge">JPEG</span>
            <span className="cw-format-badge">WEBP</span>
            <span className="cw-format-badge">PDF (single page)</span>
          </div>
        </div>
      )}

      {/* Separate Compact Recommended Dimensions Section */}
      <div className="cw-specs-card" role="note" aria-label="Recommended certificate template dimensions">
        <div className="cw-specs-title">
          <LuInfo aria-hidden="true" />
          <span>Recommended Dimensions</span>
        </div>

        <div className="cw-specs-items">
          <div className="cw-spec-chip">
            <span className="cw-spec-label">Standard HD</span>
            <strong className="cw-spec-value">1920 × 1080 px (16:9)</strong>
          </div>
          <div className="cw-spec-chip">
            <span className="cw-spec-label">Print A4 Landscape</span>
            <strong className="cw-spec-value">3508 × 2480 px (300 DPI)</strong>
          </div>
        </div>
      </div>

      {/* Step Footer */}
      <div className="cw-step-footer">
        <div className="cw-footer-status">
          {template?.originalWidth ? (
            <span className="cw-footer-ready">
              <LuCircleCheck aria-hidden="true" />
              <span>
                Master template ready: {template.originalWidth} × {template.originalHeight} px
                {template.fileSize > 0 ? ` · ${formatBytes(template.fileSize)}` : ""}
              </span>
            </span>
          ) : (
            <span className="cw-footer-hint">
              Upload or select a template to unlock Step 2 (Design Fields).
            </span>
          )}
        </div>

        <div className="cw-footer-actions">
          {template?.previewUrl && !selectedEventId && onRequireEvent && (
            <button
              type="button"
              className="cw-btn cw-btn--warning-outline"
              onClick={onRequireEvent}
            >
              Select Event First
            </button>
          )}
          <button
            type="button"
            className="cw-btn cw-btn--primary"
            disabled={!template?.previewUrl || loading || !selectedEventId}
            onClick={onContinue}
            title={
              !selectedEventId
                ? "Select an associated event in the toolbar above first"
                : !template?.previewUrl
                ? "Upload a certificate template first"
                : "Continue to Design Fields"
            }
          >
            <span>Next: Design Fields</span>
            <LuArrowRight aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

TemplateUploader.propTypes = {
  template: PropTypes.object,
  onTemplateLoaded: PropTypes.func.isRequired,
  onContinue: PropTypes.func.isRequired,
  selectedEventId: PropTypes.string,
  selectedEvent: PropTypes.object,
  eventTemplates: PropTypes.array,
  onSelectExistingTemplate: PropTypes.func,
  templatesLoading: PropTypes.bool,
  onRequireEvent: PropTypes.func,
};
