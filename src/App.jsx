import { useEffect, useState } from "react";
import { supabase } from "./lib/supabaseClient";
import Login from "./components/Login";
import ReportForm from "./components/ReportForm";
import SavedReports from "./components/SavedReports";
import MasterlistUpload from "./components/MasterlistUpload";
import "./App.css";

const TABS = {
  REPORT: "report",
  SAVED: "saved",
  MASTERLIST: "masterlist",
};

export default function App() {
  const [session, setSession] = useState(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [activeTab, setActiveTab] = useState(TABS.REPORT);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoadingSession(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  if (loadingSession) return <div className="centered-message">Loading…</div>;
  if (!session) return <Login />;

  return (
    <div>
      <div className="app-tabs">
        <button
          className={`app-tab ${activeTab === TABS.REPORT ? "app-tab--active" : ""}`}
          onClick={() => setActiveTab(TABS.REPORT)}
        >
          📋 Generate Report
        </button>
        <button
          className={`app-tab ${activeTab === TABS.SAVED ? "app-tab--active" : ""}`}
          onClick={() => setActiveTab(TABS.SAVED)}
        >
          📁 Saved Reports
        </button>
        <button
          className={`app-tab ${activeTab === TABS.MASTERLIST ? "app-tab--active" : ""}`}
          onClick={() => setActiveTab(TABS.MASTERLIST)}
        >
          📂 Update Masterlist
        </button>
      </div>

      {activeTab === TABS.REPORT && <ReportForm session={session} />}
      {activeTab === TABS.SAVED && <SavedReports session={session} />}
      {activeTab === TABS.MASTERLIST && <MasterlistUpload />}
    </div>
  );
}
