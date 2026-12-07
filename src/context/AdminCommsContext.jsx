import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import PropTypes from "prop-types";
import { useAuth } from "./AuthContext";
import { AdminCommsContext } from "../hooks/useAdminComms";
import {
  bootstrapAdminComms,
  evaluatePresenceStatus,
  getTabSessionId,
  HEARTBEAT_INTERVAL_MS,
  isCoreAdminRole,
  sendPresenceHeartbeat,
  sendPresenceOfflineKeepalive,
  subscribeAdminConversations,
  subscribeAdminPresence,
  TEAM_GROUP_ID,
} from "../services/adminCommsService";

export function AdminCommsProvider({ children }) {
  const { currentUser } = useAuth();
  const currentUid = currentUser?.uid || null;
  const isAdminEligible = Boolean(
    currentUid && isCoreAdminRole(currentUser?.role)
  );

  const [rawPresence, setRawPresence] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());

  const sessionIdRef = useRef(getTabSessionId());
  const bootstrappedUidRef = useRef(null);

  const refreshDirectory = useCallback(async () => {
    if (!isAdminEligible) return;
    try {
      setError("");
      const data = await bootstrapAdminComms();
      if (Array.isArray(data?.admins)) {
        setRawPresence((prev) => (prev.length > 0 ? prev : data.admins));
      }
    } catch (err) {
      console.warn("[AdminComms] bootstrap notice:", err?.message);
      setError(err?.message || "Failed to sync Admin Team directory.");
    }
  }, [isAdminEligible]);

  // Bootstrap directory & start presence heartbeat ONLY for verified core admins
  useEffect(() => {
    if (!isAdminEligible || !currentUid) {
      bootstrappedUidRef.current = null;
      return undefined;
    }

    let cancelled = false;
    const sessionId = sessionIdRef.current;

    async function init() {
      setLoading(true);
      if (bootstrappedUidRef.current !== currentUid) {
        bootstrappedUidRef.current = currentUid;
        await refreshDirectory();
      }
      if (!cancelled) {
        await sendPresenceHeartbeat(sessionId).catch(() => {});
        setLoading(false);
      }
    }

    init();

    const hbInterval = setInterval(() => {
      sendPresenceHeartbeat(sessionId).catch(() => {});
    }, HEARTBEAT_INTERVAL_MS);

    const clockInterval = setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        setNowMs(Date.now());
        sendPresenceHeartbeat(sessionId).catch(() => {});
      }
    };

    const handlePageHide = () => {
      sendPresenceOfflineKeepalive(sessionId);
    };

    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("beforeunload", handlePageHide);

    return () => {
      cancelled = true;
      clearInterval(hbInterval);
      clearInterval(clockInterval);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("beforeunload", handlePageHide);
      sendPresenceOfflineKeepalive(sessionId);
    };
  }, [isAdminEligible, currentUid, refreshDirectory]);

  // Real-time Firestore listeners for presence and conversations
  useEffect(() => {
    if (!isAdminEligible || !currentUid) return undefined;

    const unsubPresence = subscribeAdminPresence(
      (docs) => {
        setRawPresence(docs);
        setNowMs(Date.now());
        setLoading(false);
      },
      (err) => {
        console.warn("[AdminComms] presence listener error:", err?.code || err?.message);
        if (err?.code === "permission-denied") {
          setError(
            "Firestore security rules for Admin Team presence are not yet deployed."
          );
        }
        setLoading(false);
      }
    );

    const unsubConversations = subscribeAdminConversations(
      currentUid,
      (list) => {
        setConversations(list);
      },
      (err) => {
        console.warn("[AdminComms] conversations listener error:", err?.code || err?.message);
      }
    );

    return () => {
      unsubPresence();
      unsubConversations();
    };
  }, [isAdminEligible, currentUid]);

  const admins = useMemo(() => {
    if (!isAdminEligible) return [];
    return rawPresence
      .map((item) => {
        const status = evaluatePresenceStatus(item, nowMs);
        const isSelf = item.uid === currentUid;
        const online =
          status.online ||
          (isSelf && !item.sessions ? true : Boolean(item.online && !item.sessions));
        return {
          uid: item.uid,
          name: item.name || "Administrator",
          email: item.email || "",
          role: item.role,
          photoURL: item.photoURL || null,
          online,
          activeSessions: status.activeSessions,
          lastSeenMs: status.lastSeenMs,
        };
      })
      .sort((a, b) => {
        if (a.uid === currentUid && b.uid !== currentUid) return -1;
        if (b.uid === currentUid && a.uid !== currentUid) return 1;
        if (a.online !== b.online) return a.online ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [isAdminEligible, rawPresence, nowMs, currentUid]);

  const onlineCount = useMemo(
    () => admins.filter((a) => a.online).length,
    [admins]
  );

  const safeConversations = useMemo(
    () => (isAdminEligible ? conversations : []),
    [isAdminEligible, conversations]
  );

  const totalUnreadCount = useMemo(() => {
    if (!currentUid || !isAdminEligible) return 0;
    return safeConversations.reduce((sum, conv) => {
      const count = Number(conv?.unreadCounts?.[currentUid]) || 0;
      return sum + count;
    }, 0);
  }, [safeConversations, currentUid, isAdminEligible]);

  const value = useMemo(
    () => ({
      isAdminEligible,
      admins,
      onlineCount,
      totalAdmins: admins.length,
      conversations: safeConversations,
      totalUnreadCount,
      teamGroupId: TEAM_GROUP_ID,
      loading: isAdminEligible ? loading : false,
      error: isAdminEligible ? error : "",
      nowMs,
      refreshDirectory,
    }),
    [
      isAdminEligible,
      admins,
      onlineCount,
      safeConversations,
      totalUnreadCount,
      loading,
      error,
      nowMs,
      refreshDirectory,
    ]
  );

  return (
    <AdminCommsContext.Provider value={value}>
      {children}
    </AdminCommsContext.Provider>
  );
}

AdminCommsProvider.propTypes = {
  children: PropTypes.node.isRequired,
};
