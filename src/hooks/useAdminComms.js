import { createContext, useContext } from "react";

export const AdminCommsContext = createContext({
  isAdminEligible: false,
  admins: [],
  onlineCount: 0,
  totalAdmins: 0,
  conversations: [],
  totalUnreadCount: 0,
  loading: false,
  error: "",
  nowMs: Date.now(),
  refreshDirectory: async () => {},
});

export const useAdminComms = () => useContext(AdminCommsContext);
