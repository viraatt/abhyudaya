import { useState, useEffect, useRef, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import PropTypes from "prop-types";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  LuArrowLeft,
  LuCalendar,
  LuChevronDown,
  LuCircleAlert,
  LuCircleCheck,
  LuLayers,
  LuTag,
} from "react-icons/lu";
import CertificateStepper from "./CertificateStepper";
import TemplateUploader from "./TemplateUploader";
import CertificateDesigner from "./CertificateDesigner";
import DataUploader from "./DataUploader";
import DataMapper from "./DataMapper";
import CertificatePreview from "./CertificatePreview";
import GenerationProgress from "./GenerationProgress";
import {
  normalizeTemplateElements,
  elementsToLegacyFields,
  SCHEMA_VERSION,
} from "./designer/elementSchema";
import { autoMapFields, autoMapElements } from "../../../utils/fieldMappingHelper";
import { loadRemoteTemplate, revokeTemplatePreview } from "../../../utils/pdfTemplateHelper";
import { getCachedTemplate, setCachedTemplate } from "../../../utils/templateCache";
import {
  saveCertificateTemplate,
  getCertificateTemplateById,
  getCertificateTemplatesByEventId,
} from "../../../Firebase/certificateTemplateService";
import { getAllEvents } from "../../../Firebase/eventService";
import { useToast } from "../../components/Toast";
import "./CertificateGenerator.css";

export default function CertificateWizard({ onExit }) {
  const [searchParams] = useSearchParams();
  const templateIdParam = searchParams.get("templateId");
  const stepParam = searchParams.get("step");
  const toast = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [currentStep, setCurrentStep] = useState(1);
  const [maxUnlockedStep, setMaxUnlockedStep] = useState(1);

  // Separate Event and Batch state
  const [selectedEventId, setSelectedEventId] = useState("");
  const [batchName, setBatchName] = useState("Abhyudaya Certificate Batch");
  const [eventValidationError, setEventValidationError] = useState(false);
  const isBatchNameCustomRef = useRef(false);

  // Events list & loading states
  const [eventsList, setEventsList] = useState([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [eventsError, setEventsError] = useState("");

  // Templates belonging to currently selected event
  const [eventTemplates, setEventTemplates] = useState([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);

  // Step 1: Template background
  const [template, setTemplate] = useState(null);

  // Step 2: Elements (v2 schema)
  const [elements, setElements] = useState([]);

  // Step 3: Participant data & mapping
  const [dataset, setDataset] = useState(null);
  const [mapping, setMapping] = useState({});

  // Meta information
  const [metaInfo, setMetaInfo] = useState({
    templateId: "",
    title: "Abhyudaya Certificate Batch",
    eventId: "",
    eventName: "",
    eventDate: "",
    certificateType: "Participation",
  });

  const [saveStatus, setSaveStatus] = useState("");

  const activeRequestIdRef = useRef(0);
  const abortControllerRef = useRef(null);
  const eventSelectRef = useRef(null);

  // Memoized currently selected event object
  const selectedEvent = useMemo(() => {
    if (!selectedEventId) return null;
    return eventsList.find((ev) => ev.id === selectedEventId) || null;
  }, [eventsList, selectedEventId]);

  // Load all available events with error handling
  useEffect(() => {
    let isMounted = true;
    setEventsLoading(true);
    setEventsError("");
    getAllEvents()
      .then((events) => {
        if (!isMounted) return;
        const validEvents = Array.isArray(events) ? events : [];
        setEventsList(validEvents);
        setEventsLoading(false);
      })
      .catch((err) => {
        console.warn("Could not load events list:", err);
        if (isMounted) {
          setEventsError("Failed to load events list. Please refresh and try again.");
          setEventsLoading(false);
        }
      });
    return () => {
      isMounted = false;
    };
  }, []);

  // Fetch templates for currently selected event
  useEffect(() => {
    if (!selectedEventId) {
      setEventTemplates([]);
      return;
    }
    let isMounted = true;
    setTemplatesLoading(true);
    const evTitle = selectedEvent?.title || "";
    getCertificateTemplatesByEventId(selectedEventId, evTitle)
      .then((tpls) => {
        if (isMounted) setEventTemplates(tpls || []);
      })
      .catch((err) => console.warn("Failed to load templates for event:", err))
      .finally(() => {
        if (isMounted) setTemplatesLoading(false);
      });
    return () => {
      isMounted = false;
    };
  }, [selectedEventId, selectedEvent?.title]);

  // Preload template if templateId in URL
  useEffect(() => {
    if (!templateIdParam) return;

    const currentReqId = ++activeRequestIdRef.current;
    if (abortControllerRef.current) {
      try {
        abortControllerRef.current.abort();
      } catch {
        // ignore abort error
      }
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Check if template is already fully cached in memory (instant 0ms load)
    const cachedTpl = getCachedTemplate(templateIdParam);

    getCertificateTemplateById(templateIdParam)
      .then(async (tpl) => {
        if (currentReqId !== activeRequestIdRef.current || !tpl) return;

        let previewUrl = tpl.templateUrl;
        let blob = cachedTpl?.blob || null;
        let arrayBuffer = cachedTpl?.arrayBuffer || null;

        if (cachedTpl?.previewUrl) {
          previewUrl = cachedTpl.previewUrl;
        } else if (tpl.templateUrl) {
          try {
            const loaded = await loadRemoteTemplate(
              tpl.templateUrl,
              {
                id: tpl.id,
                originalWidth: tpl.originalWidth,
                originalHeight: tpl.originalHeight,
                fileName: tpl.title || "template",
              },
              { signal: controller.signal }
            );
            if (currentReqId !== activeRequestIdRef.current) return;
            previewUrl = loaded.previewUrl;
            blob = loaded.blob;
            arrayBuffer = loaded.arrayBuffer;
          } catch (loadErr) {
            if (loadErr?.name === "AbortError" || controller.signal.aborted) {
              return;
            }
            console.warn("Failed to convert remote template to blob URL:", loadErr);
          }
        }

        if (currentReqId !== activeRequestIdRef.current) return;

        const tplObj = {
          id: tpl.id,
          name: tpl.title || "Saved Template",
          previewUrl,
          blob,
          arrayBuffer,
          storageUrl: tpl.templateUrl,
          storagePath: tpl.storagePath || "",
          originalWidth: Number(tpl.originalWidth) || 1920,
          originalHeight: Number(tpl.originalHeight) || 1080,
        };

        setCachedTemplate(tpl.id, tplObj, [tpl.templateUrl]);
        setTemplate(tplObj);

        const normalizedElements = normalizeTemplateElements(
          tpl,
          Number(tpl.originalWidth) || 1920,
          Number(tpl.originalHeight) || 1080
        );
        setElements(normalizedElements);

        let associatedEventId = tpl.eventId || "";
        if (!associatedEventId && tpl.eventName && eventsList.length > 0) {
          const matchEv = eventsList.find((ev) => ev.title === tpl.eventName);
          if (matchEv) associatedEventId = matchEv.id;
        }

        if (associatedEventId) {
          setSelectedEventId(associatedEventId);
          setEventValidationError(false);
        }

        if (!isBatchNameCustomRef.current && tpl.title) {
          setBatchName(tpl.title);
        }

        setMetaInfo((prev) => ({
          ...prev,
          templateId: tpl.id,
          eventId: associatedEventId || prev.eventId,
          title: tpl.title || prev.title,
          eventName: tpl.eventName || prev.eventName,
          eventDate: tpl.eventDate || prev.eventDate,
          certificateType: tpl.certificateType || prev.certificateType,
        }));

        const targetStep = stepParam ? Math.min(5, Math.max(1, Number(stepParam))) : 2;
        setMaxUnlockedStep((prev) => Math.max(prev, targetStep));
        setCurrentStep(targetStep);
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        console.error("Error loading template from URL parameter:", err);
      });

    return () => {
      try {
        controller.abort();
      } catch {
        // ignore abort error
      }
    };
  }, [templateIdParam, stepParam, eventsList]);

  // Reconcile template from URL with eventsList once events are loaded
  useEffect(() => {
    if (!selectedEventId && metaInfo.eventName && eventsList.length > 0) {
      const matchEv = eventsList.find(
        (ev) => ev.title === metaInfo.eventName || ev.id === metaInfo.eventId
      );
      if (matchEv) {
        setSelectedEventId(matchEv.id);
        setEventValidationError(false);
        setMetaInfo((prev) => ({
          ...prev,
          eventId: matchEv.id,
          eventName: matchEv.title,
          eventDate: matchEv.eventStartDate || prev.eventDate,
        }));
      }
    }
  }, [eventsList, metaInfo.eventName, metaInfo.eventId, selectedEventId]);

  // Event Switching Handler
  const handleEventChange = (newEventId) => {
    if (newEventId === selectedEventId) return;

    setSelectedEventId(newEventId);
    if (newEventId) {
      setEventValidationError(false);
    }
    const foundEvent = eventsList.find((ev) => ev.id === newEventId);

    if (!isBatchNameCustomRef.current) {
      if (foundEvent) {
        const defaultTitle = `${foundEvent.title} Certificate Batch`;
        setBatchName(defaultTitle);
        setMetaInfo((prev) => ({ ...prev, title: defaultTitle }));
      } else {
        setBatchName("Abhyudaya Certificate Batch");
      }
    }

    if (template?.previewUrl && template.previewUrl.startsWith("blob:")) {
      revokeTemplatePreview(template.previewUrl);
    }
    setTemplate(null);
    setElements([]);
    setDataset(null);
    setMapping({});
    setCurrentStep(1);
    setMaxUnlockedStep(1);

    setMetaInfo((prev) => ({
      ...prev,
      templateId: "",
      eventId: newEventId,
      eventName: foundEvent ? foundEvent.title : "",
      eventDate: foundEvent?.eventStartDate || "",
    }));
  };

  // Batch Name Input Handler
  const handleBatchNameChange = (e) => {
    const val = e.target.value;
    isBatchNameCustomRef.current = true;
    setBatchName(val);
    setMetaInfo((prev) => ({ ...prev, title: val }));
  };

  // Select existing saved template for this event
  const handleSelectExistingTemplate = async (tpl) => {
    if (!tpl) return;
    const currentReqId = ++activeRequestIdRef.current;
    if (abortControllerRef.current) {
      try {
        abortControllerRef.current.abort();
      } catch {
        // ignore abort error
      }
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const cachedTpl = getCachedTemplate(tpl.id);
    let previewUrl = tpl.templateUrl;
    let blob = cachedTpl?.blob || null;
    let arrayBuffer = cachedTpl?.arrayBuffer || null;

    if (cachedTpl?.previewUrl) {
      previewUrl = cachedTpl.previewUrl;
    } else if (tpl.templateUrl) {
      try {
        const loaded = await loadRemoteTemplate(
          tpl.templateUrl,
          {
            id: tpl.id,
            originalWidth: tpl.originalWidth,
            originalHeight: tpl.originalHeight,
            fileName: tpl.title || "template",
          },
          { signal: controller.signal }
        );
        if (currentReqId !== activeRequestIdRef.current) return;
        previewUrl = loaded.previewUrl;
        blob = loaded.blob;
        arrayBuffer = loaded.arrayBuffer;
      } catch (loadErr) {
        if (loadErr?.name === "AbortError") return;
        console.warn("Failed to convert remote template to blob URL:", loadErr);
      }
    }

    if (currentReqId !== activeRequestIdRef.current) return;

    const tplObj = {
      id: tpl.id,
      name: tpl.title || "Saved Template",
      previewUrl,
      blob,
      arrayBuffer,
      storageUrl: tpl.templateUrl,
      storagePath: tpl.storagePath || "",
      originalWidth: Number(tpl.originalWidth) || 1920,
      originalHeight: Number(tpl.originalHeight) || 1080,
    };

    setCachedTemplate(tpl.id, tplObj, [tpl.templateUrl]);
    setTemplate(tplObj);

    const normalizedElements = normalizeTemplateElements(
      tpl,
      Number(tpl.originalWidth) || 1920,
      Number(tpl.originalHeight) || 1080
    );
    setElements(normalizedElements);

    setMetaInfo((prev) => ({
      ...prev,
      templateId: tpl.id,
      eventId: selectedEventId,
      eventName: selectedEvent?.title || tpl.eventName || prev.eventName,
      eventDate: selectedEvent?.eventStartDate || tpl.eventDate || prev.eventDate,
      certificateType: tpl.certificateType || prev.certificateType,
    }));

    toast?.success?.(`Loaded saved template "${tpl.title || "Untitled"}"`);
    setMaxUnlockedStep((prev) => Math.max(prev, 2));
    setCurrentStep(2);
  };

  // Cleanup blob URL on unmount
  useEffect(() => {
    return () => {
      if (template?.previewUrl && template.previewUrl.startsWith("blob:")) {
        revokeTemplatePreview(template.previewUrl);
      }
    };
  }, [template?.previewUrl]);

  const requireEventSelected = () => {
    setEventValidationError(true);
    toast?.warning?.("Please select an event before proceeding.");
    eventSelectRef.current?.focus();
  };

  const unlockStep = (step) => {
    if (!selectedEventId && step > 1) {
      requireEventSelected();
      return;
    }
    setMaxUnlockedStep((prev) => Math.max(prev, step));
    setCurrentStep(step);
  };

  // Step 1 handler
  const handleTemplateLoaded = (templateData) => {
    if (
      template?.previewUrl &&
      template.previewUrl.startsWith("blob:") &&
      template.previewUrl !== templateData?.previewUrl
    ) {
      revokeTemplatePreview(template.previewUrl);
    }
    setTemplate(templateData);
    // Reset elements only when a truly new template file is chosen or cleared
    if (!templateData || templateData.previewUrl !== template?.previewUrl) {
      setElements([]);
    }
  };

  // Step 3: When CSV/Excel data is parsed
  const handleDataParsed = (parsedData) => {
    setDataset(parsedData);
    const legacyFields = elementsToLegacyFields(elements);
    const initialMapping =
      legacyFields.length > 0
        ? autoMapFields(legacyFields, parsedData.columns)
        : autoMapElements(elements, parsedData.columns);
    setMapping(initialMapping);
  };

  const handleClearData = () => {
    setDataset(null);
    setMapping({});
  };

  // Save template to Firestore with eventId association
  const handleSaveTemplate = async () => {
    if (!template) return;
    if (!selectedEventId) {
      requireEventSelected();
      return;
    }
    setSaveStatus("saving");
    try {
      const legacyFields = elementsToLegacyFields(elements);

      const savedId = await saveCertificateTemplate({
        id: metaInfo.templateId || template.id || undefined,
        title: batchName || metaInfo.title || "Certificate Template",
        eventId: selectedEventId,
        eventName: selectedEvent ? selectedEvent.title : metaInfo.eventName,
        eventDate: selectedEvent?.eventStartDate || metaInfo.eventDate,
        certificateType: metaInfo.certificateType || "Participation",
        templateUrl: template.storageUrl || template.previewUrl || "",
        storagePath: template.storagePath || "",
        originalWidth: template.originalWidth,
        originalHeight: template.originalHeight,
        elements,
        version: SCHEMA_VERSION,
        fields: legacyFields,
        status: "active",
      });

      setMetaInfo((prev) => ({ ...prev, templateId: savedId }));
      setSaveStatus("saved");
      toast?.success?.("Template layout saved to cloud.");
      setTimeout(() => setSaveStatus(""), 3500);

      if (selectedEventId) {
        getCertificateTemplatesByEventId(selectedEventId, selectedEvent?.title || "")
          .then((tpls) => setEventTemplates(tpls || []))
          .catch(() => {});
      }
    } catch (err) {
      console.error("Failed to save template:", err);
      toast?.error?.("Failed to save template: " + (err.message || "Unknown error"));
      setSaveStatus("error");
    }
  };

  const legacyFields = elementsToLegacyFields(elements);

  const stepTransition = prefersReducedMotion
    ? {}
    : {
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -6 },
        transition: { duration: 0.2, ease: [0.16, 1, 0.3, 1] },
      };

  return (
    <div className="cw-container">
      {/* Compact SaaS Generator Toolbar */}
      <section className="cw-toolbar-card" aria-label="Certificate Generator Configuration">
        <div className="cw-toolbar-top">
          <div className="cw-toolbar-identity">
            <button
              type="button"
              className="cw-back-btn"
              onClick={onExit}
              title="Return to Certificates"
            >
              <LuArrowLeft aria-hidden="true" />
              <span>Back to Certificates</span>
            </button>

            <div className="cw-toolbar-heading-group">
              <div className="cw-toolbar-title-row">
                <h2 className="cw-toolbar-title">Bulk Certificate Generator</h2>

                {selectedEvent ? (
                  <span className="cw-status-badge cw-status-badge--active">
                    <LuCircleCheck className="cw-status-badge-icon" aria-hidden="true" />
                    <span>{selectedEvent.title}</span>
                  </span>
                ) : (
                  <span className="cw-status-badge cw-status-badge--pending">
                    <span className="cw-status-dot" aria-hidden="true" />
                    <span>No Event Selected</span>
                  </span>
                )}

                {selectedEventId && (
                  <span className="cw-id-chip" title="Firestore Event ID">
                    {selectedEventId}
                  </span>
                )}
              </div>

              {selectedEvent && (selectedEvent.eventStartDate || selectedEvent.venue || selectedEvent.category) && (
                <div className="cw-event-meta-line">
                  {selectedEvent.eventStartDate && (
                    <span className="cw-event-meta-item">
                      <LuCalendar aria-hidden="true" />
                      {selectedEvent.eventStartDate}
                    </span>
                  )}
                  {selectedEvent.category && (
                    <span className="cw-event-meta-item">
                      <LuTag aria-hidden="true" />
                      {selectedEvent.category}
                    </span>
                  )}
                  {selectedEvent.venue && (
                    <span className="cw-event-meta-item">{selectedEvent.venue}</span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="cw-toolbar-controls">
            {/* Event Selection Field */}
            <div className="cw-control-field">
              <label htmlFor="wizardEventSelect" className="cw-control-label">
                Associated Event <span className="cw-req-star">*</span>
              </label>
              <div
                className={`cw-select-wrap ${
                  eventValidationError && !selectedEventId ? "has-error" : ""
                } ${selectedEventId ? "is-selected" : ""}`}
              >
                <LuCalendar className="cw-input-leading-icon" aria-hidden="true" />
                <select
                  ref={eventSelectRef}
                  id="wizardEventSelect"
                  className="cw-select"
                  value={selectedEventId}
                  onChange={(e) => handleEventChange(e.target.value)}
                  disabled={eventsLoading}
                  aria-invalid={eventValidationError && !selectedEventId}
                  aria-describedby={
                    eventValidationError && !selectedEventId
                      ? "wizardEventError"
                      : undefined
                  }
                >
                  <option value="">
                    {eventsLoading
                      ? "Loading events..."
                      : eventsList.length === 0
                      ? "No events available — create an event first"
                      : "Choose an event..."}
                  </option>
                  {eventsList.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title}
                      {ev.eventStartDate ? ` · ${ev.eventStartDate}` : ""}
                      {ev.status ? ` (${ev.status})` : ""}
                    </option>
                  ))}
                </select>
                <LuChevronDown className="cw-select-chevron" aria-hidden="true" />
              </div>

              {!eventsLoading && eventsList.length === 0 && !eventsError && (
                <p className="cw-field-helper cw-field-helper--muted">
                  No events found in the database yet. Create an event first to issue certificates.
                </p>
              )}

              {eventValidationError && !selectedEventId && (
                <p id="wizardEventError" className="cw-field-helper cw-field-helper--error" role="alert">
                  <LuCircleAlert aria-hidden="true" />
                  <span>Select an event to unlock field design and batch generation.</span>
                </p>
              )}
            </div>

            {/* Batch Name Field */}
            <div className="cw-control-field">
              <label htmlFor="wizardBatchNameInput" className="cw-control-label">
                Certificate Batch Name
              </label>
              <div className="cw-input-wrap">
                <LuLayers className="cw-input-leading-icon" aria-hidden="true" />
                <input
                  id="wizardBatchNameInput"
                  type="text"
                  className="cw-input"
                  value={batchName}
                  onChange={handleBatchNameChange}
                  placeholder="e.g. TechBloom 2.0 Participation Batch"
                  title="Certificate Batch Title"
                />
              </div>
            </div>
          </div>
        </div>

        {eventsError && (
          <div className="cw-alert cw-alert--error cw-toolbar-alert" role="alert">
            <LuCircleAlert className="cw-alert-icon" aria-hidden="true" />
            <span>{eventsError}</span>
          </div>
        )}
      </section>

      {/* Horizontal 5-Step Progress Indicator */}
      <CertificateStepper
        currentStep={currentStep}
        onStepClick={(s) => {
          if (!selectedEventId && s > 1) {
            requireEventSelected();
            return;
          }
          setCurrentStep(s);
        }}
        maxUnlockedStep={maxUnlockedStep}
      />

      {/* Active Step Workspace */}
      <div className="cw-workspace-card">
        <AnimatePresence mode="wait">
          {currentStep === 1 && (
            <motion.div key="step-1" {...stepTransition}>
              <TemplateUploader
                template={template}
                onTemplateLoaded={handleTemplateLoaded}
                onContinue={() => unlockStep(2)}
                selectedEventId={selectedEventId}
                selectedEvent={selectedEvent}
                eventTemplates={eventTemplates}
                onSelectExistingTemplate={handleSelectExistingTemplate}
                templatesLoading={templatesLoading}
                onRequireEvent={requireEventSelected}
              />
            </motion.div>
          )}

          {currentStep === 2 && template && (
            <motion.div key="step-2" {...stepTransition}>
              <CertificateDesigner
                template={template}
                elements={elements}
                onElementsChange={setElements}
                onBack={() => setCurrentStep(1)}
                onSaveTemplate={handleSaveTemplate}
                saveStatus={saveStatus}
                dataset={dataset}
                previewDataset={dataset}
                previewMapping={mapping}
                onContinue={() => {
                  if (dataset?.columns) {
                    const freshMapping = autoMapElements(elements, dataset.columns);
                    setMapping((prev) => ({ ...freshMapping, ...prev }));
                  }
                  unlockStep(3);
                }}
              />
            </motion.div>
          )}

          {currentStep === 3 && (
            <motion.div key="step-3" className="cert-step-3-wrapper" {...stepTransition}>
              <DataUploader
                dataset={dataset}
                onDataParsed={handleDataParsed}
                onClearData={handleClearData}
              />

              {dataset && (
                <DataMapper
                  fields={legacyFields}
                  dataset={dataset}
                  mapping={mapping}
                  onMappingChange={setMapping}
                  onBack={() => setCurrentStep(2)}
                  onContinue={() => unlockStep(4)}
                  eventName={selectedEvent?.title || metaInfo.eventName}
                  eventDate={selectedEvent?.eventStartDate || metaInfo.eventDate}
                />
              )}
            </motion.div>
          )}

          {currentStep === 4 && template && dataset && (
            <motion.div key="step-4" {...stepTransition}>
              <CertificatePreview
                template={template}
                fields={legacyFields}
                elements={elements}
                dataset={dataset}
                mapping={mapping}
                onBack={() => setCurrentStep(3)}
                onContinue={() => unlockStep(5)}
                eventId={selectedEventId}
                eventName={selectedEvent?.title || metaInfo.eventName}
                eventDate={selectedEvent?.eventStartDate || metaInfo.eventDate}
              />
            </motion.div>
          )}

          {currentStep === 5 && template && dataset && (
            <motion.div key="step-5" {...stepTransition}>
              <GenerationProgress
                template={template}
                fields={legacyFields}
                elements={elements}
                dataset={dataset}
                mapping={mapping}
                metaInfo={metaInfo}
                selectedEventId={selectedEventId}
                selectedEvent={selectedEvent}
                batchName={batchName}
                onBack={() => setCurrentStep(4)}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

CertificateWizard.propTypes = {
  onExit: PropTypes.func,
};
