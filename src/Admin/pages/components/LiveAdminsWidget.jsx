import { Link, useNavigate } from "react-router-dom";
import { LuArrowRight, LuMessageSquare, LuUsers } from "react-icons/lu";
import { useAuth } from "../../../context/AuthContext";
import { useAdminComms } from "../../../hooks/useAdminComms";
import {
  formatLastSeen,
  getRoleDisplayName,
} from "../../../services/adminCommsService";
import "../style/adminTeamHub.css";

function getInitials(name = "") {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "A";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
}

export default function LiveAdminsWidget() {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const {
    admins,
    onlineCount,
    totalAdmins,
    presenceError,
    totalUnreadCount,
    loading,
    nowMs,
  } = useAdminComms();

  return (
    <section className="law-card" aria-label="Live Administrators">
      <div className="law-header">
        <div className="law-title-group">
          <h3>
            <LuUsers style={{ color: "#c48b18" }} aria-hidden="true" />
            <span>Admin Team · Live Presence</span>
            <span className="ath-online-pill" style={{ fontSize: "0.74rem", padding: "3px 10px" }}>
              <span className="ath-pulse-dot" aria-hidden="true" />
              {presenceError
                ? "Live presence unavailable"
                : totalAdmins > 0
                ? `${onlineCount} of ${totalAdmins} online`
                : "Team status unavailable"}
            </span>
          </h3>
          <p>
            Click any administrator to open a private 1-to-1 chat or enter the Team Hub
          </p>
        </div>

        <div className="law-actions">
          <Link to="/admin/team-hub" className="law-open-btn">
            <LuMessageSquare aria-hidden="true" />
            <span>
              Open Team Chat{totalUnreadCount > 0 ? ` (${totalUnreadCount})` : ""}
            </span>
            <LuArrowRight aria-hidden="true" />
          </Link>
        </div>
      </div>

      {loading && admins.length === 0 ? (
        <p style={{ fontSize: "0.86rem", color: "#64748b", margin: 0 }}>
          Loading administrator presence...
        </p>
      ) : (
        <div className="law-grid">
          {admins.map((adminItem) => {
            const isSelf = adminItem.uid === currentUser?.uid;
            return (
              <button
                key={adminItem.uid}
                type="button"
                className="law-admin-tile"
                onClick={() =>
                  navigate(
                    isSelf
                      ? "/admin/team-hub"
                      : `/admin/team-hub?dm=${encodeURIComponent(adminItem.uid)}`
                  )
                }
                title={
                  isSelf
                    ? "Open Admin Team Hub"
                    : `Start private chat with ${adminItem.name}`
                }
              >
                <div className="ath-avatar-wrap">
                  {adminItem.photoURL ? (
                    <img
                      src={adminItem.photoURL}
                      alt={adminItem.name}
                      className="ath-avatar-img"
                    />
                  ) : (
                    <span className="ath-avatar-fallback">
                      {getInitials(adminItem.name)}
                    </span>
                  )}
                  <span
                    className={`ath-presence-dot ${
                      adminItem.online ? "is-online" : ""
                    }`}
                  />
                </div>

                <div className="law-tile-meta">
                  <div className="law-tile-name">
                    {adminItem.name}
                    {isSelf ? " (You)" : ""}
                  </div>
                  <div
                    className={`law-tile-sub ${
                      adminItem.online ? "is-online" : ""
                    }`}
                  >
                    {getRoleDisplayName(adminItem.role)} ·{" "}
                    {adminItem.online
                      ? "Online"
                      : `Last seen ${formatLastSeen(adminItem.lastSeenMs, nowMs)}`}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
