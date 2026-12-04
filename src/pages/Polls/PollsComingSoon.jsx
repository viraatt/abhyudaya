import { motion, useReducedMotion } from "framer-motion";
import SEO from "../../components/seo/SEO.jsx";
import BreadcrumbSchema from "../../components/seo/schemas/BreadcrumbSchema.jsx";
import "./PollsComingSoon.css";

const SITE_URL = "https://www.abhyudayaclub.in";

/**
 * Bespoke architectural illustration symbolizing collective student voices
 * converging into shared community decisions.
 */
function CollectiveChoiceIllustration() {
  return (
    <svg
      className="polls-soon__svg"
      viewBox="0 0 320 256"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id="pollsCoreGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#eeb84a" stopOpacity="0.38" />
          <stop offset="60%" stopColor="#eeb84a" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#eeb84a" stopOpacity="0" />
        </radialGradient>

        <linearGradient id="pollsOrbitGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#f7d189" stopOpacity="0.7" />
          <stop offset="50%" stopColor="#fbf4e8" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#a5424a" stopOpacity="0.55" />
        </linearGradient>

        <linearGradient id="pollsCardBg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#1c2549" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#121833" stopOpacity="0.88" />
        </linearGradient>

        <linearGradient id="pollsSunStroke" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#f7d189" />
          <stop offset="100%" stopColor="#eeb84a" />
        </linearGradient>

        <linearGradient id="pollsLinkBeam" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#eeb84a" stopOpacity="0.05" />
          <stop offset="50%" stopColor="#eeb84a" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#f7d189" stopOpacity="0.12" />
        </linearGradient>
      </defs>

      {/* Soft core radial glow */}
      <circle cx="160" cy="128" r="96" fill="url(#pollsCoreGlow)" />

      {/* Outer astrolabe orbital ring */}
      <g className="polls-soon__orbit-outer">
        <circle
          cx="160"
          cy="128"
          r="94"
          stroke="rgba(251, 244, 232, 0.14)"
          strokeWidth="1"
          strokeDasharray="3 7"
        />
        <circle cx="160" cy="34" r="2.5" fill="#eeb84a" opacity="0.85" />
        <circle cx="254" cy="128" r="2" fill="#fbf4e8" opacity="0.55" />
        <circle cx="160" cy="222" r="2" fill="#a5424a" opacity="0.7" />
      </g>

      {/* Inner precision orbital ring */}
      <g className="polls-soon__orbit-inner">
        <circle
          cx="160"
          cy="128"
          r="64"
          stroke="url(#pollsOrbitGrad)"
          strokeWidth="1.25"
          strokeDasharray="58 14 14 14"
          strokeLinecap="round"
        />
        <circle cx="105" cy="96" r="2.2" fill="#f7d189" opacity="0.9" />
      </g>

      {/* Connection paths from voice nodes to central decision prism */}
      <path
        d="M78 86 C108 94, 124 106, 138 116"
        stroke="url(#pollsLinkBeam)"
        strokeWidth="1.3"
        strokeDasharray="4 4"
      />
      <path
        d="M242 82 C214 92, 198 104, 182 116"
        stroke="url(#pollsLinkBeam)"
        strokeWidth="1.3"
        strokeDasharray="4 4"
      />
      <path
        d="M224 182 C202 170, 188 156, 176 146"
        stroke="url(#pollsLinkBeam)"
        strokeWidth="1.3"
        strokeDasharray="4 4"
      />

      {/* Pulse wave from central choice node */}
      <circle
        className="polls-soon__pulse-ring"
        cx="160"
        cy="128"
        r="34"
        stroke="#eeb84a"
        strokeWidth="1.1"
        opacity="0.45"
      />

      {/* Floating Voice Node 1 (Top-left: Poll Option Bars) */}
      <g className="polls-soon__node-float-1">
        <rect
          x="22"
          y="56"
          width="66"
          height="46"
          rx="11"
          fill="url(#pollsCardBg)"
          stroke="rgba(251, 244, 232, 0.16)"
          strokeWidth="1"
        />
        <rect x="31" y="68" width="48" height="5" rx="2.5" fill="rgba(251, 244, 232, 0.12)" />
        <rect x="31" y="68" width="34" height="5" rx="2.5" fill="#eeb84a" />
        <rect x="31" y="79" width="48" height="5" rx="2.5" fill="rgba(251, 244, 232, 0.12)" />
        <rect x="31" y="79" width="21" height="5" rx="2.5" fill="#f7d189" opacity="0.72" />
        <rect x="31" y="90" width="36" height="4" rx="2" fill="rgba(251, 244, 232, 0.18)" />
      </g>

      {/* Floating Voice Node 2 (Top-right: Community Voice Capsule) */}
      <g className="polls-soon__node-float-2">
        <rect
          x="230"
          y="50"
          width="68"
          height="44"
          rx="11"
          fill="url(#pollsCardBg)"
          stroke="rgba(238, 184, 74, 0.28)"
          strokeWidth="1"
        />
        <circle cx="246" cy="72" r="7" fill="rgba(238, 184, 74, 0.18)" stroke="#eeb84a" strokeWidth="1.2" />
        <circle cx="246" cy="72" r="2.4" fill="#f7d189" />
        <rect x="259" y="66" width="29" height="4.5" rx="2.25" fill="rgba(251, 244, 232, 0.72)" />
        <rect x="259" y="74" width="21" height="4" rx="2" fill="rgba(251, 244, 232, 0.28)" />
      </g>

      {/* Floating Voice Node 3 (Bottom-right: Collective Consensus) */}
      <g className="polls-soon__node-float-3">
        <rect
          x="212"
          y="164"
          width="74"
          height="42"
          rx="11"
          fill="url(#pollsCardBg)"
          stroke="rgba(251, 244, 232, 0.16)"
          strokeWidth="1"
        />
        <circle cx="229" cy="185" r="5" fill="#eeb84a" opacity="0.9" />
        <circle cx="237" cy="185" r="5" fill="#a5424a" opacity="0.9" />
        <circle cx="245" cy="185" r="5" fill="#fbf4e8" opacity="0.85" />
        <rect x="256" y="182.5" width="20" height="5" rx="2.5" fill="rgba(238, 184, 74, 0.45)" />
      </g>

      {/* Subtle Bottom-left Student Spark Accent */}
      <g className="polls-soon__node-float-2">
        <circle
          cx="66"
          cy="178"
          r="15"
          fill="url(#pollsCardBg)"
          stroke="rgba(251, 244, 232, 0.16)"
          strokeWidth="1"
        />
        <path
          d="M66 171 L67.8 176.2 L73 178 L67.8 179.8 L66 185 L64.2 179.8 L59 178 L64.2 176.2 Z"
          fill="#f7d189"
          opacity="0.9"
        />
      </g>

      {/* Central Collective Choice Prism */}
      <g>
        <rect
          x="130"
          y="98"
          width="60"
          height="60"
          rx="18"
          fill="#161d3a"
          stroke="url(#pollsSunStroke)"
          strokeWidth="1.6"
        />
        <rect
          x="135"
          y="103"
          width="50"
          height="50"
          rx="14"
          fill="rgba(238, 184, 74, 0.08)"
          stroke="rgba(251, 244, 232, 0.12)"
          strokeWidth="0.9"
        />
        {/* Clean ballot / consensus check mark */}
        <path
          d="M148 128.5 L156 136.5 L172.5 119.5"
          stroke="#f7d189"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

export default function PollsComingSoon() {
  const prefersReducedMotion = useReducedMotion();

  const ease = [0.16, 1, 0.3, 1];

  const fadeUp = (delay = 0) =>
    prefersReducedMotion
      ? {}
      : {
          initial: { opacity: 0, y: 18 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.65, delay, ease },
        };

  const visualReveal = prefersReducedMotion
    ? {}
    : {
        initial: { opacity: 0, scale: 0.94 },
        animate: { opacity: 1, scale: 1 },
        transition: { duration: 0.75, delay: 0.08, ease },
      };

  const breadcrumbItems = [
    { name: "Home", url: SITE_URL },
    { name: "Polls", url: `${SITE_URL}/polls` },
  ];

  const webPageSchema = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: "Community Polls — Coming Soon | Abhyudaya Club",
    description:
      "Abhyudaya Club community polling system is under development. Soon members will be able to share opinions, participate in polls, and make their voice count.",
    url: `${SITE_URL}/polls`,
    isPartOf: {
      "@id": `${SITE_URL}/#website`,
    },
  };

  return (
    <section className="polls-soon" aria-labelledby="polls-soon-heading">
      <SEO
        title="Polls — Coming Soon | Abhyudaya Club"
        description="Something exciting is brewing at Abhyudaya Club. Soon, you'll be able to share your opinions, participate in community polls, and make your voice count."
        canonical={`${SITE_URL}/polls`}
        keywords="Abhyudaya Club Polls, MPEC Kanpur Student Polls, Abhyudaya Community Voting"
      >
        <script type="application/ld+json">{JSON.stringify(webPageSchema)}</script>
      </SEO>
      <BreadcrumbSchema items={breadcrumbItems} />

      {/* Ambient Atmospheric Layers */}
      <div className="polls-soon__grid" aria-hidden="true" />
      <div className="polls-soon__glow polls-soon__glow--sun" aria-hidden="true" />
      <div className="polls-soon__glow polls-soon__glow--horizon" aria-hidden="true" />

      <div className="polls-soon__particles" aria-hidden="true">
        <span className="polls-soon__particle polls-soon__particle--1" />
        <span className="polls-soon__particle polls-soon__particle--2" />
        <span className="polls-soon__particle polls-soon__particle--3" />
        <span className="polls-soon__particle polls-soon__particle--4" />
      </div>

      {/* Main Content Stage */}
      <div className="polls-soon__stage">
        <motion.div className="polls-soon__eyebrow" {...fadeUp(0)}>
          <span className="polls-soon__eyebrow-mark" aria-hidden="true" />
          <span>ABHYUDAYA COMMUNITY</span>
        </motion.div>

        <motion.div className="polls-soon__visual" {...visualReveal}>
          <div className="polls-soon__visual-aura" aria-hidden="true" />
          <CollectiveChoiceIllustration />
        </motion.div>

        <motion.h1
          id="polls-soon-heading"
          className="polls-soon__title"
          {...fadeUp(0.16)}
        >
          Your Voice.{" "}
          <span className="polls-soon__title-accent">Your Choice.</span>
        </motion.h1>

        <motion.p className="polls-soon__desc" {...fadeUp(0.24)}>
          Something exciting is brewing. Soon, you&apos;ll be able to share your
          opinions, participate in community polls, and make your voice count.
        </motion.p>

        <motion.div
          className="polls-soon__status-card"
          role="status"
          aria-live="polite"
          {...fadeUp(0.32)}
        >
          <div className="polls-soon__status-row">
            <div className="polls-soon__status-left">
              <span className="polls-soon__pulse-dot" aria-hidden="true" />
              <span className="polls-soon__status-label">
                POLLING SYSTEM UNDER DEVELOPMENT
              </span>
            </div>
            <span className="polls-soon__launch-pill">Coming Soon</span>
          </div>

          <div className="polls-soon__progress-track" aria-hidden="true">
            <div className="polls-soon__progress-beam" />
          </div>
        </motion.div>
      </div>

      <div className="polls-soon__horizon" aria-hidden="true" />
    </section>
  );
}

