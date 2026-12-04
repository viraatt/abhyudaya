import { useNavigate } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import Topbar from "../components/Topbar";
import CertificateWizard from "../../components/certificates/CertificateWizard";
import "../style/admin.css";

export default function CreateCertificates() {
  const navigate = useNavigate();

  return (
    <div className="dashboard-layout cert-saas-layout">
      <Sidebar />

      <div className="dashboard-main cert-saas-main">
        <Topbar
          title="Create Certificates"
          subtitle="Design certificate layouts, map recipient records, and generate verifiable credentials in bulk."
        />

        <div className="dashboard-content cert-saas-content">
          <CertificateWizard onExit={() => navigate("/admin/certificates")} />
        </div>
      </div>
    </div>
  );
}
