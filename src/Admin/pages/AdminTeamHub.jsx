import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  LuArrowLeft,
  LuCheck,
  LuCheckCheck,
  LuFileText,
  LuLoaderCircle,
  LuMessageSquare,
  LuPaperclip,
  LuRefreshCw,
  LuSearch,
  LuSend,
  LuShieldCheck,
  LuUsers,
  LuX,
} from "react-icons/lu";
import Sidebar from "./components/Sidebar";
import Topbar from "./components/Topbar";
import { useAuth } from "../../context/AuthContext";
import { useAdminComms } from "../../hooks/useAdminComms";
import { useToast } from "../components/Toast";
import {
  formatDaySeparator,
  formatLastSeen,
  formatMessageTime,
  getRoleDisplayName,
  isCancellationError,
  markConversationRead,
  openDirectConversation,
  sendAdminMessage,
  setTypingIndicator,
  subscribeConversationMessages,
  TEAM_GROUP_ID,
  toMillisSafe,
  uploadChatAttachment,
} from "../../services/adminCommsService";
import "./style/admin.css";
import "./style/adminTeamHub.css";

function getInitials(name = "") {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "A";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
}

export default function AdminTeamHub() {
  const { currentUser } = useAuth();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    admins,
    onlineCount,
    totalAdmins,
    conversations,
    loading,
    syncing,
    error,
    presenceError,
    nowMs,
    refreshDirectory,
  } = useAdminComms();

  const [search, setSearch] = useState("");
  const [selectedChannel, setSelectedChannel] = useState({
    type: "group",
    conversationId: TEAM_GROUP_ID,
    targetAdminUid: null,
  });
  const [mobileView, setMobileView] = useState("roster"); // "roster" | "chat"
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [openingDm, setOpeningDm] = useState(false);

  const [draftText, setDraftText] = useState("");
  const [sending, setSending] = useState(false);
  const [pendingFile, setPendingFile] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const typingTimerRef = useRef(null);
  const lastTypingSentRef = useRef(0);

  const dmParam = searchParams.get("dm");

  // Map conversations by ID and by partner UID for fast unread & preview lookup
  const conversationById = useMemo(() => {
    const map = new Map();
    conversations.forEach((c) => map.set(c.id, c));
    return map;
  }, [conversations]);

  const currentUid = currentUser?.uid || null;

  const dmByPartnerUid = useMemo(() => {
    const map = new Map();
    if (!currentUid) return map;
    conversations.forEach((c) => {
      if (c.type === "direct" && Array.isArray(c.participantIds)) {
        const partnerUid = c.participantIds.find((id) => id !== currentUid);
        if (partnerUid) map.set(partnerUid, c);
      }
    });
    return map;
  }, [conversations, currentUid]);

  // Handle ?dm=<uid> query parameter from Dashboard Live Admins widget
  useEffect(() => {
    if (!dmParam || !currentUser?.uid || dmParam === currentUser.uid) return;
    let cancelled = false;
    (async () => {
      try {
        setOpeningDm(true);
        const res = await openDirectConversation(dmParam);
        if (!cancelled && res?.conversationId) {
          setSelectedChannel({
            type: "direct",
            conversationId: res.conversationId,
            targetAdminUid: dmParam,
          });
          setMobileView("chat");
        }
      } catch (err) {
        if (!cancelled) toast?.error?.(err?.message || "Could not open chat.");
      } finally {
        if (!cancelled) setOpeningDm(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dmParam, currentUser?.uid, toast]);

  // Subscribe to messages for the active conversation
  useEffect(() => {
    const convId = selectedChannel.conversationId;
    if (!convId) {
      return undefined;
    }

    let isFirstSnapshot = true;
    const unsub = subscribeConversationMessages(
      convId,
      (msgs) => {
        setMessages(msgs);
        if (isFirstSnapshot) {
          isFirstSnapshot = false;
          setMessagesLoading(false);
        }
      },
      (err) => {
        if (!isCancellationError(err)) {
          console.error("[AdminTeamHub] message subscription error:", err);
          toast?.error?.(err?.message || "Could not load conversation messages.");
        }
        setMessagesLoading(false);
      }
    );
    return () => unsub();
  }, [selectedChannel.conversationId, toast]);

  // Mark conversation as read whenever active messages update
  useEffect(() => {
    const convId = selectedChannel.conversationId;
    if (!convId || !currentUser?.uid) return;
    const conv = conversationById.get(convId);
    const unread = Number(conv?.unreadCounts?.[currentUser.uid]) || 0;
    const hasUnreadMessages = messages.some(
      (m) => m.senderUid !== currentUser.uid && !m.readBy?.[currentUser.uid]
    );
    if (unread > 0 || hasUnreadMessages) {
      markConversationRead(convId).catch((err) => {
        if (!isCancellationError(err)) {
          console.error("[AdminTeamHub] mark conversation read failed:", err);
        }
      });
    }
  }, [selectedChannel.conversationId, conversationById, messages, currentUser?.uid]);

  // Smooth scroll to newest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, selectedChannel.conversationId]);

  // Clean up typing timer on unmount or channel change
  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    };
  }, [selectedChannel.conversationId]);

  const filteredAdmins = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return admins;
    return admins.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        getRoleDisplayName(a.role).toLowerCase().includes(q)
    );
  }, [admins, search]);

  const activeConversation = conversationById.get(selectedChannel.conversationId);
  const targetAdmin = useMemo(
    () => admins.find((a) => a.uid === selectedChannel.targetAdminUid) || null,
    [admins, selectedChannel.targetAdminUid]
  );

  // Active typing participants (excluding current user, auto-expired by untilMs)
  const typingNames = useMemo(() => {
    const typingMap = activeConversation?.typing;
    if (!typingMap || typeof typingMap !== "object") return [];
    return Object.entries(typingMap)
      .filter(
        ([uid, info]) =>
          uid !== currentUid &&
          info &&
          typeof info.untilMs === "number" &&
          info.untilMs > nowMs
      )
      .map(([, info]) => info.name || "Admin");
  }, [activeConversation?.typing, currentUid, nowMs]);

  const handleSelectGroup = () => {
    setSearchParams({});
    setMessagesLoading(true);
    setSelectedChannel({
      type: "group",
      conversationId: TEAM_GROUP_ID,
      targetAdminUid: null,
    });
    setMobileView("chat");
  };

  const handleSelectAdmin = async (adminItem) => {
    if (!adminItem?.uid) return;
    if (adminItem.uid === currentUser?.uid) {
      toast?.info?.("You are viewing your own live admin status.");
      return;
    }

    setSearchParams({ dm: adminItem.uid });
    const existingDm = dmByPartnerUid.get(adminItem.uid);
    if (existingDm) {
      setMessagesLoading(true);
      setSelectedChannel({
        type: "direct",
        conversationId: existingDm.id,
        targetAdminUid: adminItem.uid,
      });
      setMobileView("chat");
      return;
    }

    setOpeningDm(true);
    try {
      const res = await openDirectConversation(adminItem.uid);
      setMessagesLoading(true);
      setSelectedChannel({
        type: "direct",
        conversationId: res.conversationId,
        targetAdminUid: adminItem.uid,
      });
      setMobileView("chat");
    } catch (err) {
      toast?.error?.(err?.message || "Failed to open private chat.");
    } finally {
      setOpeningDm(false);
    }
  };

  const handleDraftChange = (e) => {
    const nextVal = e.target.value;
    setDraftText(nextVal);
    const convId = selectedChannel.conversationId;
    if (!convId) return;

    const now = Date.now();
    if (nextVal.trim() && now - lastTypingSentRef.current > 2000) {
      lastTypingSentRef.current = now;
      setTypingIndicator(convId, true).catch((err) => {
        if (!isCancellationError(err)) {
          console.error("[AdminTeamHub] typing indicator update failed:", err);
        }
      });
    }

    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      setTypingIndicator(convId, false).catch((err) => {
        if (!isCancellationError(err)) {
          console.error("[AdminTeamHub] typing indicator clear failed:", err);
        }
      });
    }, 2600);
  };

  const handleFileChosen = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast?.error?.("Attachment must be 10 MB or smaller.");
      e.target.value = "";
      return;
    }
    setPendingFile(file);
    e.target.value = "";
  };

  const handleSendMessage = async (e) => {
    if (e) e.preventDefault();
    const convId = selectedChannel.conversationId;
    const text = draftText.trim();
    if (!convId || (!text && !pendingFile) || sending || uploadingAttachment) return;

    setSending(true);
    let uploadedAttachment = null;

    try {
      if (pendingFile) {
        setUploadingAttachment(true);
        setUploadProgress(0);
        uploadedAttachment = await uploadChatAttachment(
          convId,
          pendingFile,
          (pct) => setUploadProgress(pct)
        );
      }

      await sendAdminMessage(convId, {
        text,
        attachment: uploadedAttachment,
      });

      setDraftText("");
      setPendingFile(null);
      setUploadProgress(0);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    } catch (err) {
      toast?.error?.(err?.message || "Failed to send message.");
    } finally {
      setUploadingAttachment(false);
      setSending(false);
    }
  };

  const groupConv = conversationById.get(TEAM_GROUP_ID);
  const groupUnread = Number(groupConv?.unreadCounts?.[currentUser?.uid]) || 0;
  const presenceUnavailable = Boolean(presenceError || (error && admins.length === 0));

  const handleSyncTeam = async () => {
    const synced = await refreshDirectory();
    if (synced) toast?.success?.("Admin Team directory synced.");
  };

  return (
    <div className="dashboard-layout">
      <Sidebar />

      <div className="dashboard-main">
        <Topbar
          title="Admin Team & Live Chat"
          subtitle="Real-time presence and private internal communication for authorized Abhyudaya administrators"
        />

        <div className="dashboard-content ath-content">
          {/* Top Live Summary Strip */}
          <div className="ath-summary-bar">
            <div className="ath-summary-left">
              <div className="ath-online-pill" role="status">
                <span className="ath-pulse-dot" aria-hidden="true" />
                <span>
                  {presenceUnavailable
                    ? "Presence unavailable"
                    : `${onlineCount} of ${totalAdmins} online`}
                </span>
              </div>

              <span className="ath-security-pill">
                <LuShieldCheck aria-hidden="true" />
                <span>Verified Admins Only · Private Channel</span>
              </span>
            </div>

            <div className="ath-summary-right">
              <button
                type="button"
                className="ath-refresh-btn"
                onClick={handleSyncTeam}
                disabled={syncing}
                title="Sync administrator directory"
              >
                <LuRefreshCw className={syncing ? "cw-spin" : ""} aria-hidden="true" />
                <span>{syncing ? "Syncing…" : "Sync Team"}</span>
              </button>
            </div>
          </div>

          {error && (
            <div className="ath-error-banner" role="alert">
              <span>{error}</span>
              <button
                type="button"
                className="ath-refresh-btn"
                onClick={handleSyncTeam}
                disabled={syncing}
              >
                Retry
              </button>
            </div>
          )}

          {/* Split Roster + Chat Shell */}
          <div className="ath-shell" data-mobile-view={mobileView}>
            {/* Left Pane: Team Channel & Live Admin Roster */}
            <aside className="ath-roster-pane" aria-label="Administrators Roster">
              <div className="ath-search-box">
                <div className="ath-search-wrap">
                  <LuSearch className="ath-search-icon" aria-hidden="true" />
                  <input
                    type="search"
                    className="ath-search-input"
                    placeholder="Search admins by name or role..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    aria-label="Search administrators"
                  />
                </div>
              </div>

              <div className="ath-roster-scroll">
                {/* Common Group Channel */}
                <div>
                  <div className="ath-roster-section-title">
                    <span>Team Channel</span>
                  </div>
                  <div className="ath-list">
                    <button
                      type="button"
                      className={`ath-roster-item ${
                        selectedChannel.type === "group" ? "is-active" : ""
                      }`}
                      onClick={handleSelectGroup}
                    >
                      <div className="ath-avatar-wrap">
                        <div className="ath-group-avatar" aria-hidden="true">
                          <LuUsers />
                        </div>
                      </div>
                      <div className="ath-roster-meta">
                        <div className="ath-roster-top">
                          <span className="ath-roster-name">Admin Team Hub</span>
                          {groupConv?.lastMessage?.createdAtMs && (
                            <span className="ath-time-label">
                              {formatMessageTime(groupConv.lastMessage.createdAtMs)}
                            </span>
                          )}
                        </div>
                        <div className="ath-roster-sub">
                          <span className="ath-status-text">
                            {groupConv?.lastMessage
                              ? `${groupConv.lastMessage.senderName}: ${groupConv.lastMessage.text}`
                              : "Team-wide announcements & discussions"}
                          </span>
                          {groupUnread > 0 && (
                            <span className="ath-unread-badge">{groupUnread}</span>
                          )}
                        </div>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Live Admins Directory */}
                <div>
                  <div className="ath-roster-section-title">
                    <span>Registered Admins</span>
                    <span>{presenceUnavailable ? "Presence unavailable" : `${onlineCount}/${totalAdmins} online`}</span>
                  </div>

                  {loading && admins.length === 0 ? (
                    <div style={{ padding: "16px", textAlign: "center", color: "#64748b", fontSize: "0.85rem" }}>
                      Loading administrators...
                    </div>
                  ) : (
                    <div className="ath-list">
                      {filteredAdmins.map((adminItem) => {
                        const isSelf = adminItem.uid === currentUser?.uid;
                        const dmConv = dmByPartnerUid.get(adminItem.uid);
                        const unread =
                          Number(dmConv?.unreadCounts?.[currentUser?.uid]) || 0;
                        const isSelected =
                          selectedChannel.type === "direct" &&
                          selectedChannel.targetAdminUid === adminItem.uid;

                        return (
                          <button
                            key={adminItem.uid}
                            type="button"
                            className={`ath-roster-item ${isSelected ? "is-active" : ""}`}
                            onClick={() => handleSelectAdmin(adminItem)}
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
                                  adminItem.online && !presenceUnavailable ? "is-online" : ""
                                }`}
                                title={presenceUnavailable ? "Live presence unavailable" : adminItem.online ? "Online" : "Offline"}
                              />
                            </div>

                            <div className="ath-roster-meta">
                              <div className="ath-roster-top">
                                <span className="ath-roster-name">
                                  <span>{adminItem.name}</span>
                                  {isSelf && <span className="ath-you-tag">You</span>}
                                </span>
                                <span className="ath-role-badge">
                                  {getRoleDisplayName(adminItem.role)}
                                </span>
                              </div>

                              <div className="ath-roster-sub">
                                <span
                                  className={`ath-status-text ${
                                    adminItem.online && !presenceUnavailable ? "is-online" : ""
                                  }`}
                                >
                                  {presenceUnavailable
                                    ? "Live presence unavailable"
                                    : dmConv?.lastMessage?.text
                                    ? dmConv.lastMessage.text
                                    : adminItem.online
                                    ? adminItem.activeSessions > 1
                                      ? `Online · ${adminItem.activeSessions} tabs`
                                      : "Online now"
                                    : `Last seen ${formatLastSeen(adminItem.lastSeenMs, nowMs)}`}
                                </span>
                                {unread > 0 && (
                                  <span className="ath-unread-badge">{unread}</span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </aside>

            {/* Right Pane: Conversation View */}
            <section className="ath-chat-pane" aria-label="Active Conversation">
              {/* Header */}
              <div className="ath-chat-header">
                <div className="ath-chat-header-left">
                  <button
                    type="button"
                    className="ath-mobile-back-btn"
                    onClick={() => setMobileView("roster")}
                    aria-label="Back to Admin Roster"
                  >
                    <LuArrowLeft aria-hidden="true" />
                  </button>

                  {selectedChannel.type === "group" ? (
                    <>
                      <div className="ath-group-avatar" aria-hidden="true">
                        <LuUsers />
                      </div>
                      <div>
                        <h2 className="ath-chat-title">Admin Team Hub</h2>
                        <p className="ath-chat-subtitle">
                          {presenceUnavailable
                            ? `${totalAdmins} administrators · Live presence unavailable`
                            : `${totalAdmins} administrators · ${onlineCount} currently online`}
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="ath-avatar-wrap">
                        {targetAdmin?.photoURL ? (
                          <img
                            src={targetAdmin.photoURL}
                            alt={targetAdmin.name}
                            className="ath-avatar-img"
                          />
                        ) : (
                          <span className="ath-avatar-fallback">
                            {getInitials(targetAdmin?.name || "Admin")}
                          </span>
                        )}
                        <span
                          className={`ath-presence-dot ${
                              targetAdmin?.online && !presenceUnavailable ? "is-online" : ""
                          }`}
                        />
                      </div>
                      <div>
                        <h2 className="ath-chat-title">
                          <span>{targetAdmin?.name || "Private Admin Chat"}</span>
                          {targetAdmin?.role && (
                            <span className="ath-role-badge">
                              {getRoleDisplayName(targetAdmin.role)}
                            </span>
                          )}
                        </h2>
                        <p
                          className={`ath-chat-subtitle ${
                            targetAdmin?.online && !presenceUnavailable ? "is-online" : ""
                          }`}
                        >
                          {presenceUnavailable
                            ? "Live presence unavailable"
                            : targetAdmin?.online
                            ? "Online now · End-to-end admin access only"
                            : `Offline · Last seen ${formatLastSeen(
                                targetAdmin?.lastSeenMs,
                                nowMs
                              )}`}
                        </p>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Message History */}
              <div className="ath-messages-area">
                {openingDm || messagesLoading ? (
                  <div className="ath-empty-chat">
                    <LuLoaderCircle className="cw-spin" size={28} />
                    <p>Loading conversation history...</p>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="ath-empty-chat">
                    <div className="ath-empty-icon">
                      <LuMessageSquare aria-hidden="true" />
                    </div>
                    <h3>
                      {selectedChannel.type === "group"
                        ? "Welcome to Admin Team Hub"
                        : `Start a private chat with ${targetAdmin?.name || "this admin"}`}
                    </h3>
                    <p>
                      {selectedChannel.type === "group"
                        ? "Share announcements, coordinate events, and collaborate securely with fellow Abhyudaya administrators."
                        : "Messages are persistent, private to you both, and strictly inaccessible to regular members."}
                    </p>
                  </div>
                ) : (
                  messages.map((msg, idx) => {
                    const isMine = msg.senderUid === currentUser?.uid;
                    const msgMs = msg.createdAtMs || toMillisSafe(msg.createdAt);
                    const prevMsg = idx > 0 ? messages[idx - 1] : null;
                    const prevMs = prevMsg
                      ? prevMsg.createdAtMs || toMillisSafe(prevMsg.createdAt)
                      : 0;
                    const showDay =
                      !prevMsg ||
                      formatDaySeparator(msgMs, nowMs) !==
                        formatDaySeparator(prevMs, nowMs);

                    const readEntries = Object.keys(msg.readBy || {}).filter(
                      (uid) => uid !== currentUser?.uid
                    );
                    const isReadByRecipient =
                      selectedChannel.type === "direct"
                        ? Boolean(
                            selectedChannel.targetAdminUid &&
                              msg.readBy?.[selectedChannel.targetAdminUid]
                          )
                        : readEntries.length > 0;

                    return (
                      <div key={msg.id} style={{ display: "flex", flexDirection: "column" }}>
                        {showDay && (
                          <div className="ath-day-divider">
                            <span>{formatDaySeparator(msgMs, nowMs)}</span>
                          </div>
                        )}

                        <div
                          className={`ath-msg-row ${isMine ? "is-mine" : "is-theirs"}`}
                        >
                          {!isMine && (
                            <div className="ath-msg-avatar" aria-hidden="true">
                              {msg.senderPhoto ? (
                                <img
                                  src={msg.senderPhoto}
                                  alt={msg.senderName}
                                  className="ath-msg-avatar"
                                />
                              ) : (
                                getInitials(msg.senderName)
                              )}
                            </div>
                          )}

                          <div className="ath-msg-bubble">
                            {!isMine && selectedChannel.type === "group" && (
                              <div className="ath-msg-sender-line">
                                <strong>{msg.senderName}</strong>
                                <span>{getRoleDisplayName(msg.senderRole)}</span>
                              </div>
                            )}

                            {msg.text && <div>{msg.text}</div>}

                            {msg.attachment?.url && (
                              <div className="ath-msg-attachment">
                                {msg.attachment.kind === "image" ? (
                                  <a
                                    href={msg.attachment.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    <img
                                      src={msg.attachment.url}
                                      alt={msg.attachment.name || "Attachment"}
                                      className="ath-msg-img"
                                      loading="lazy"
                                    />
                                  </a>
                                ) : (
                                  <a
                                    href={msg.attachment.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="ath-msg-file-card"
                                  >
                                    <LuFileText aria-hidden="true" />
                                    <span>{msg.attachment.name || "Download file"}</span>
                                  </a>
                                )}
                              </div>
                            )}

                            <div className="ath-msg-meta">
                              <span>{formatMessageTime(msgMs)}</span>
                              {isMine &&
                                (isReadByRecipient ? (
                                  <LuCheckCheck
                                    className="ath-receipt-icon is-read"
                                    title={
                                      selectedChannel.type === "group"
                                        ? `Seen by ${readEntries.length} admin(s)`
                                        : "Read"
                                    }
                                  />
                                ) : (
                                  <LuCheck
                                    className="ath-receipt-icon"
                                    title="Delivered"
                                  />
                                ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Live Typing Indicator */}
              {typingNames.length > 0 && (
                <div className="ath-typing-bar" role="status">
                  <span className="ath-typing-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                  <span>
                    {typingNames.join(", ")}{" "}
                    {typingNames.length === 1 ? "is" : "are"} typing...
                  </span>
                </div>
              )}

              {/* Message Composer */}
              <form className="ath-composer-wrap" onSubmit={handleSendMessage}>
                {pendingFile && (
                  <div className="ath-pending-attachment">
                    <span>
                      <LuPaperclip aria-hidden="true" />{" "}
                      <strong>{pendingFile.name}</strong> (
                      {(pendingFile.size / 1024).toFixed(1)} KB)
                      {uploadingAttachment ? ` · Uploading ${uploadProgress}%` : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPendingFile(null)}
                      disabled={uploadingAttachment}
                      style={{
                        background: "none",
                        border: "none",
                        cursor: "pointer",
                        color: "#64748b",
                      }}
                      aria-label="Remove attachment"
                    >
                      <LuX />
                    </button>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip"
                  style={{ display: "none" }}
                  onChange={handleFileChosen}
                />

                <div className="ath-composer-row">
                  <button
                    type="button"
                    className="ath-attach-btn"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sending || uploadingAttachment}
                    title="Attach image or document (max 10 MB)"
                    aria-label="Attach file"
                  >
                    <LuPaperclip aria-hidden="true" />
                  </button>

                  <textarea
                    rows={1}
                    className="ath-composer-input"
                    placeholder={
                      selectedChannel.type === "group"
                        ? "Message Admin Team Hub..."
                        : `Message ${targetAdmin?.name || "administrator"}...`
                    }
                    value={draftText}
                    onChange={handleDraftChange}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSendMessage();
                      }
                    }}
                  />

                  <button
                    type="submit"
                    className="ath-send-btn"
                    disabled={
                      (!draftText.trim() && !pendingFile) ||
                      sending ||
                      uploadingAttachment
                    }
                  >
                    {sending || uploadingAttachment ? (
                      <LuLoaderCircle className="cw-spin" aria-hidden="true" />
                    ) : (
                      <LuSend aria-hidden="true" />
                    )}
                    <span>Send</span>
                  </button>
                </div>
              </form>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
