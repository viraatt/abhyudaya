import { createContext, useContext } from "react";

export const AdminCommsContext = createContext({
  isAdminEligible: false,
  admins: [],
  onlineCount: 0,
  totalAdmins: 0,
  conversations: [],
  totalUnreadCount: 0,
  loading: false,
  syncing: false,
  error: "",
  presenceError: "",
  nowMs: Date.now(),
  refreshDirectory: async () => {},
});

export const useAdminComms = () => useContext(AdminCommsContext);
