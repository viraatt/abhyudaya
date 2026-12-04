import PropTypes from "prop-types";
import { LuCheck } from "react-icons/lu";

const STEPS = [
  { step: 1, label: "Template", subtitle: "Background Design" },
  { step: 2, label: "Design Fields", subtitle: "Configure Text" },
  { step: 3, label: "Recipient Data", subtitle: "Upload Recipient Data" },
  { step: 4, label: "Live Preview", subtitle: "Preview Certificates" },
  { step: 5, label: "Generate", subtitle: "Generate Certificates" },
];

export default function CertificateStepper({
  currentStep,
  onStepClick,
  maxUnlockedStep = 1,
}) {
  const progressRatio = ((currentStep - 1) / (STEPS.length - 1)) * 100;

  return (
    <nav className="cw-stepper-card" aria-label="Certificate Generation Progress">
      <div className="cw-stepper-track-wrap" aria-hidden="true">
        <div
          className="cw-stepper-track-fill"
          style={{ width: `${Math.max(0, Math.min(100, progressRatio))}%` }}
        />
      </div>

      <ol className="cw-stepper-list">
        {STEPS.map((s, idx) => {
          const isCompleted = currentStep > s.step;
          const isActive = currentStep === s.step;
          const isClickable = s.step <= maxUnlockedStep && s.step !== currentStep;
          const isUpcoming = !isCompleted && !isActive;

          return (
            <li
              key={s.step}
              className={`cw-stepper-node ${isActive ? "is-active" : ""} ${
                isCompleted ? "is-completed" : ""
              } ${isUpcoming ? "is-upcoming" : ""}`}
            >
              <button
                type="button"
                className={`cw-step-btn ${isClickable ? "is-clickable" : ""}`}
                onClick={() => isClickable && onStepClick?.(s.step)}
                disabled={!isClickable}
                aria-current={isActive ? "step" : undefined}
                title={
                  isClickable
                    ? `Jump to Step ${s.step}: ${s.label}`
                    : isActive
                    ? `Current Step: ${s.label}`
                    : `Complete previous steps to unlock ${s.label}`
                }
              >
                <span className="cw-step-indicator">
                  {isCompleted ? (
                    <LuCheck className="cw-step-check-icon" aria-hidden="true" />
                  ) : (
                    <span>{s.step}</span>
                  )}
                </span>

                <span className="cw-step-copy">
                  <span className="cw-step-label">{s.label}</span>
                  <span className="cw-step-subtitle">{s.subtitle}</span>
                </span>
              </button>

              {idx < STEPS.length - 1 && (
                <div
                  className={`cw-step-connector ${
                    currentStep > s.step ? "is-filled" : ""
                  }`}
                  aria-hidden="true"
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

CertificateStepper.propTypes = {
  currentStep: PropTypes.number.isRequired,
  onStepClick: PropTypes.func,
  maxUnlockedStep: PropTypes.number,
};
