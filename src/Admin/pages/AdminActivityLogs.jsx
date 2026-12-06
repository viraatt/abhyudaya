import { useEffect, useMemo, useState } from "react";
import {
  LuActivity,
  LuArchive,
  LuChevronDown,
  LuChevronUp,
  LuLock,
  LuLogIn,
  LuLogOut,
  LuPencil,
  LuPlus,
  LuSend,
  LuShield,
  LuShieldCheck,
  LuTrash2,
  LuTriangleAlert,
} from "react-icons/lu";
import Sidebar from "./components/Sidebar";
import Topbar from "./components/Topbar";
import { useAdminComms } from "../../hooks/useAdminComms";
import {
  AUDIT_ACTIONS,
  AUDIT_MODULES,
  fetchAuditLogsPage,
  subscribeAuditLogs,
} from "../../services/auditLogService";
import "./style/admin.css";
import "./style/adminActivityLogs.css";

function getActionVisual(action = "", status = "success") {
  if (status === "failed") return { icon: <LuTriangleAlert />, cls: "is-failed" };
  const a = String(action).toUpperCase();
  if (a === "CREATE" || a === "BULK_GENERATE") return { icon: <LuPlus />, cls: "is-create" };
  if (a === "DELETE") return { icon: <LuTrash2 />, cls: "is-delete" };
  if (a === "PUBLISH" || a === "BROADCAST") return { icon: <LuSend />, cls: "is-publish" };
  if (a === "ROLE_CHANGE") return { icon: <LuShield />, cls: "is-auth" };
  if (a === "LOGIN") return { icon: <LuLogIn />, cls: "is-auth" };
  if (a === "LOGOUT") return { icon: <LuLogOut />, cls: "is-auth" };
  if (a === "CLOSE") return { icon: <LuLock />, cls: "is-publish" };
  if (a === "ARCHIVE") return { icon: <LuArchive />, cls: "is-update" };
  return { icon: <LuPencil />, cls: "is-update" };
}

function formatExactTimestamp(ms) {
  if (!ms) return "—";
  return new Date(ms).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function getInitials(name = "") {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "A";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
}

export default function AdminActivityLogs() {
  const { admins } = useAdminComms();

  const [liveLogs, setLiveLogs] = useState([]);
  const [olderLogs, setOlderLogs] = useState([]);
  const [nextCursorMs, setNextCursorMs] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [expandedIds, setExpandedIds] = useState(() => new Set());

  // Filters
  const [search, setSearch] = useState("");
  const [filterAdminUid, setFilterAdminUid] = useState("");
  const [filterModule, setFilterModule] = useState("");
  const [filterAction, setFilterAction] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  useEffect(() => {
    const unsub = subscribeAuditLogs({
      limitCount: 60,
      onUpdate: (items) => {
        setLiveLogs(items);
        setLoading(false);
        setError("");
      },
      onError: (err) => {
        console.warn("[AdminActivityLogs] realtime error:", err?.message);
        setError("Real-time audit stream unavailable. Check Firestore rules deployment.");
        setLoading(false);
      },
    });
    return () => unsub();
  }, []);

  // Merge live logs + paginated older logs without duplicates
  const allLogs = useMemo(() => {
    const seen = new Set();
    const merged = [];
    for (const item of [...liveLogs, ...olderLogs]) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
    }
    merged.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
    return merged;
  }, [liveLogs, olderLogs]);

  const filteredLogs = useMemo(() => {
    const startMs = startDate ? Date.parse(`${startDate}T00:00:00`) : 0;
    const endMs = endDate ? Date.parse(`${endDate}T23:59:59.999`) : 0;
    const q = search.trim().toLowerCase();

    return allLogs.filter((log) => {
      if (filterAdminUid && log.adminUid !== filterAdminUid) return false;
      if (filterModule && log.module !== filterModule) return false;
      if (filterAction && log.action !== filterAction) return false;
      if (startMs && (log.createdAtMs || 0) < startMs) return false;
      if (endMs && (log.createdAtMs || 0) > endMs) return false;
      if (q) {
        const hay = [
          log.adminName,
          log.adminEmail,
          log.module,
          log.action,
          log.recordId,
          log.recordTitle,
          log.description,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allLogs, filterAdminUid, filterModule, filterAction, startDate, endDate, search]);

  const stats = useMemo(() => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayMs = todayStart.getTime();
    let todayCount = 0;
    let diffCount = 0;
    const actorUids = new Set();

    for (const l of allLogs) {
      if ((l.createdAtMs || 0) >= todayMs) todayCount++;
      if (l.previousValue || l.newValue) diffCount++;
      if (l.adminUid) actorUids.add(l.adminUid);
    }

    return {
      total: allLogs.length,
      todayCount,
      diffCount,
      uniqueAdmins: actorUids.size,
    };
  }, [allLogs]);

  const toggleExpand = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleLoadOlder = async () => {
    const lastMs =
      nextCursorMs ||
      (allLogs.length > 0 ? allLogs[allLogs.length - 1].createdAtMs : 0);
    if (!lastMs) return;

    setLoadingMore(true);
    try {
      const res = await fetchAuditLogsPage({
        adminUid: filterAdminUid,
        module: filterModule,
        action: filterAction,
        startDate,
        endDate,
        search,
        cursorMs: lastMs,
        limitCount: 30,
      });
      setOlderLogs((prev) => [...prev, ...(res.logs || [])]);
      setNextCursorMs(res.nextCursorMs || null);
    } catch (err) {
      setError(err?.message || "Failed to load older activity logs.");
    } finally {
      setLoadingMore(false);
    }
  };

  const resetFilters = () => {
    setSearch("");
    setFilterAdminUid("");
    setFilterModule("");
    setFilterAction("");
    setStartDate("");
    setEndDate("");
  };

  return (
    <div className="dashboard-layout">
      <Sidebar />

      <div className="dashboard-main">
        <Topbar
          title="Activity & Audit Logs"
          subtitle="Server-recorded administrative activity. Direct client-side changes are not currently included."
        />

        <div className="dashboard-content aal-content">
          {/* Top Live Status Bar */}
          <div className="aal-top-bar">
            <div className="aal-top-left">
              <span className="aal-live-pill" role="status">
                <span className="aal-live-dot" aria-hidden="true" />
                <span>Live Activity Stream</span>
              </span>
              <span className="aal-immutable-pill">
                <LuShieldCheck aria-hidden="true" />
                <span>Append-Only · Tamper-Protected</span>
              </span>
            </div>
          </div>

          {/* Summary Metrics */}
          <div className="aal-stats-row">
            <div className="aal-stat-card">
              <span className="aal-stat-label">Loaded Events</span>
              <span className="aal-stat-value">{stats.total}</span>
            </div>
            <div className="aal-stat-card">
              <span className="aal-stat-label">Today&apos;s Actions</span>
              <span className="aal-stat-value">{stats.todayCount}</span>
            </div>
            <div className="aal-stat-card">
              <span className="aal-stat-label">With Before/After Diff</span>
              <span className="aal-stat-value">{stats.diffCount}</span>
            </div>
            <div className="aal-stat-card">
              <span className="aal-stat-label">Active Admins</span>
              <span className="aal-stat-value">{stats.uniqueAdmins}</span>
            </div>
          </div>

          {/* Filters */}
          <div className="aal-filters-card">
            <div className="aal-filters-grid">
              <div className="aal-filter-field">
                <label htmlFor="aalSearch">Search</label>
                <input
                  id="aalSearch"
                  type="search"
                  className="aal-input"
                  placeholder="Admin name, record ID, description..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <div className="aal-filter-field">
                <label htmlFor="aalAdmin">Administrator</label>
                <select
                  id="aalAdmin"
                  className="aal-select"
                  value={filterAdminUid}
                  onChange={(e) => setFilterAdminUid(e.target.value)}
                >
                  <option value="">All Admins</option>
                  {admins.map((a) => (
                    <option key={a.uid} value={a.uid}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="aal-filter-field">
                <label htmlFor="aalModule">Module</label>
                <select
                  id="aalModule"
                  className="aal-select"
                  value={filterModule}
                  onChange={(e) => setFilterModule(e.target.value)}
                >
                  <option value="">All Modules</option>
                  {AUDIT_MODULES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="aal-filter-field">
                <label htmlFor="aalAction">Action Type</label>
                <select
                  id="aalAction"
                  className="aal-select"
                  value={filterAction}
                  onChange={(e) => setFilterAction(e.target.value)}
                >
                  <option value="">All Actions</option>
                  {AUDIT_ACTIONS.map((act) => (
                    <option key={act} value={act}>
                      {act}
                    </option>
                  ))}
                </select>
              </div>

              <div className="aal-filter-field">
                <label htmlFor="aalStart">Date Range</label>
                <div style={{ display: "flex", gap: "6px" }}>
                  <input
                    id="aalStart"
                    type="date"
                    className="aal-input"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    aria-label="Start date"
                  />
                  <input
                    type="date"
                    className="aal-input"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    aria-label="End date"
                  />
                </div>
              </div>

              <button type="button" className="aal-reset-btn" onClick={resetFilters}>
                Reset
              </button>
            </div>
          </div>

          {error && (
            <div className="ath-error-banner" role="alert">
              <span>{error}</span>
            </div>
          )}

          {/* Timeline */}
          <div className="aal-timeline-card">
            {loading ? (
              <div className="aal-empty">Loading activity logs...</div>
            ) : filteredLogs.length === 0 ? (
              <div className="aal-empty">
                <LuActivity size={26} style={{ marginBottom: "8px", opacity: 0.6 }} />
                <div>No audit events match your current filters.</div>
              </div>
            ) : (
              <>
                <div className="aal-timeline-list">
                  {filteredLogs.map((log) => {
                    const visual = getActionVisual(log.action, log.status);
                    const hasDiff = Boolean(log.previousValue || log.newValue || log.errorMessage);
                    const isExpanded = expandedIds.has(log.id);

                    return (
                      <div key={log.id} className="aal-row">
                        <div
                          className="aal-row-main"
                          onClick={() => hasDiff && toggleExpand(log.id)}
                          role={hasDiff ? "button" : undefined}
                          tabIndex={hasDiff ? 0 : undefined}
                          onKeyDown={(e) => {
                            if (hasDiff && (e.key === "Enter" || e.key === " ")) {
                              e.preventDefault();
                              toggleExpand(log.id);
                            }
                          }}
                        >
                          <div className="aal-row-left">
                            <div className={`aal-action-icon ${visual.cls}`} aria-hidden="true">
                              {visual.icon}
                            </div>

                            <div className="aal-row-body">
                              <div className="aal-row-headline">
                                <span className="aal-admin-chip">
                                  {log.adminPhoto ? (
                                    <img
                                      src={log.adminPhoto}
                                      alt={log.adminName}
                                      className="aal-admin-avatar"
                                    />
                                  ) : (
                                    <span className="aal-admin-avatar">
                                      {getInitials(log.adminName || "A")}
                                    </span>
                                  )}
                                  <span>{log.adminName || log.adminEmail || "Administrator"}</span>
                                </span>

                                <span className="aal-badge aal-badge--action">
                                  {log.action}
                                </span>
                                <span className="aal-badge aal-badge--module">
                                  {log.module}
                                </span>
                                {log.status === "failed" && (
                                  <span className="aal-badge aal-badge--failed">Failed</span>
                                )}
                              </div>

                              <p className="aal-desc">{log.description}</p>

                              <div className="aal-meta-line">
                                {log.recordId && (
                                  <span className="aal-record-id">
                                    ID: {log.recordId}
                                  </span>
                                )}
                                {log.recordTitle && <span>Record: {log.recordTitle}</span>}
                                {log.adminRole && <span>Role: {log.adminRole}</span>}
                              </div>
                            </div>
                          </div>

                          <div className="aal-row-right">
                            <span className="aal-timestamp">
                              {formatExactTimestamp(log.createdAtMs)}
                            </span>
                            {hasDiff && (
                              <button
                                type="button"
                                className="aal-expand-btn"
                                aria-label={isExpanded ? "Collapse details" : "Expand details"}
                              >
                                {isExpanded ? <LuChevronUp /> : <LuChevronDown />}
                              </button>
                            )}
                          </div>
                        </div>

                        {isExpanded && hasDiff && (
                          <div className="aal-diff-panel">
                            <div className="aal-diff-grid">
                              {log.previousValue && (
                                <div className="aal-diff-box is-prev">
                                  <h4 className="aal-diff-title">Previous Value</h4>
                                  <pre className="aal-diff-pre">
                                    {JSON.stringify(log.previousValue, null, 2)}
                                  </pre>
                                </div>
                              )}
                              {log.newValue && (
                                <div className="aal-diff-box is-next">
                                  <h4 className="aal-diff-title">New Value</h4>
                                  <pre className="aal-diff-pre">
                                    {JSON.stringify(log.newValue, null, 2)}
                                  </pre>
                                </div>
                              )}
                              {log.errorMessage && (
                                <div className="aal-diff-box is-prev">
                                  <h4 className="aal-diff-title">Error Details</h4>
                                  <pre className="aal-diff-pre">{log.errorMessage}</pre>
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="aal-pagination-bar">
                  <button
                    type="button"
                    className="aal-load-more-btn"
                    onClick={handleLoadOlder}
                    disabled={loadingMore}
                  >
                    {loadingMore ? "Loading..." : "Load Older Activities"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
