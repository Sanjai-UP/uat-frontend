import { useEffect, useState } from "react";
import { supabase } from "../lib/supabaseClient";

const STATUS = {
  LOADING: "loading",
  READY: "ready",
  ERROR: "error",
};

export default function SavedReports({ session }) {
  const [reports, setReports] = useState([]);
  const [status, setStatus] = useState(STATUS.LOADING);
  const [errorMsg, setErrorMsg] = useState("");
  const [downloadingId, setDownloadingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [confirmId, setConfirmId] = useState(null); // report id pending delete confirm

  useEffect(() => {
    loadReports();
  }, []);

  async function loadReports() {
    setStatus(STATUS.LOADING);
    const { data, error } = await supabase
      .from("report_submissions")
      .select("id, created_at, status, field_values, generated_docx_path")
      .eq("status", "generated")
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      setErrorMsg(error.message);
      setStatus(STATUS.ERROR);
      return;
    }

    setReports(data ?? []);
    setStatus(STATUS.READY);
  }

  async function handleDownload(report) {
    setDownloadingId(report.id);
    try {
      const { data, error } = await supabase.storage
        .from("generated-reports")
        .createSignedUrl(`${report.id}/report.docx`, 3600, {
          download: `${sanitizeFilename(report.field_values?.site_address ?? "")}.docx`,
        });

      if (error || !data) throw new Error(error?.message ?? "Failed to create download link");
      window.open(data.signedUrl, "_blank");
    } catch (err) {
      alert(`Download failed: ${err.message}`);
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleDelete(report) {
    setDeletingId(report.id);
    setConfirmId(null);
    try {
      // 1. Delete generated docx from storage
      await supabase.storage
        .from("generated-reports")
        .remove([`${report.id}/report.docx`]);

      // 2. Delete uploaded photos from storage
      const photoPaths = Object.values(report.field_values?.photo_paths ?? {});
      if (photoPaths.length > 0) {
        await supabase.storage.from("submission-photos").remove(photoPaths);
      }

      // 3. Delete submission row
      const { error } = await supabase
        .from("report_submissions")
        .delete()
        .eq("id", report.id);

      if (error) throw new Error(error.message);

      // 4. Remove from local state
      setReports((prev) => prev.filter((r) => r.id !== report.id));
    } catch (err) {
      alert(`Delete failed: ${err.message}`);
    } finally {
      setDeletingId(null);
    }
  }

  function sanitizeFilename(raw) {
    return raw.trim().replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, "_").slice(0, 80) || "UAT_Report";
  }

  function formatDate(iso) {
    const d = new Date(iso);
    return d.toLocaleDateString("en-SG", { day: "2-digit", month: "short", year: "numeric" }) +
      " " + d.toLocaleTimeString("en-SG", { hour: "2-digit", minute: "2-digit" });
  }

  return (
    <div className="saved-reports">
      <div className="saved-reports__header">
        <h2>Saved Reports</h2>
        <button className="secondary-btn" onClick={loadReports}>↻ Refresh</button>
      </div>

      {status === STATUS.LOADING && (
        <div className="saved-reports__empty">Loading reports…</div>
      )}

      {status === STATUS.ERROR && (
        <div className="form-error">{errorMsg}</div>
      )}

      {status === STATUS.READY && reports.length === 0 && (
        <div className="saved-reports__empty">No generated reports yet.</div>
      )}

      {status === STATUS.READY && reports.length > 0 && (
        <div className="saved-reports__list">
          {reports.map((r) => {
            const addr = r.field_values?.site_address ?? "—";
            const ftth = r.field_values?.ftth_ref ?? "—";
            const date = r.field_values?.installation_date ?? "";
            const isDownloading = downloadingId === r.id;
            const isDeleting = deletingId === r.id;
            const isPendingConfirm = confirmId === r.id;

            return (
              <div key={r.id} className={`report-card ${isPendingConfirm ? "report-card--confirm" : ""}`}>
                <div className="report-card__main">
                  <div className="report-card__addr">{addr}</div>
                  <div className="report-card__meta">
                    <span>FTTH: {ftth}</span>
                    {date && <span>Installation: {date}</span>}
                    <span>Generated: {formatDate(r.created_at)}</span>
                  </div>
                </div>

                {isPendingConfirm ? (
                  <div className="report-card__confirm">
                    <span>Delete this report?</span>
                    <button
                      className="delete-btn delete-btn--confirm"
                      onClick={() => handleDelete(r)}
                      disabled={isDeleting}
                    >
                      {isDeleting ? "Deleting…" : "Yes, delete"}
                    </button>
                    <button
                      className="secondary-btn"
                      onClick={() => setConfirmId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="report-card__actions">
                    <button
                      className="download-btn report-card__dl"
                      onClick={() => handleDownload(r)}
                      disabled={isDownloading || isDeleting}
                    >
                      {isDownloading ? "…" : "⬇ Download"}
                    </button>
                    <button
                      className="delete-btn"
                      onClick={() => setConfirmId(r.id)}
                      disabled={isDownloading || isDeleting}
                    >
                      🗑 Delete
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
