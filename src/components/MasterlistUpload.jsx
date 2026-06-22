import { useRef, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import * as XLSX from "xlsx";

const STATUS = {
  IDLE: "idle",
  PROCESSING: "processing",
  DONE: "done",
  ERROR: "error",
};

export default function MasterlistUpload() {
  const inputRef = useRef(null);
  const [status, setStatus] = useState(STATUS.IDLE);
  const [message, setMessage] = useState("");
  const [fileName, setFileName] = useState("");
  const [rowCount, setRowCount] = useState(0);

  async function handleFile(file) {
    if (!file) return;
    setFileName(file.name);
    setStatus(STATUS.PROCESSING);
    setMessage("Reading Excel file…");

    try {
      // 1. Parse Excel
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });

      if (rows.length === 0) throw new Error("Excel file is empty or has no data rows.");

      // 2. Map columns to DB fields
      // Adjust these keys to match your actual Excel column headers
      const mapped = rows.map((row) => {
        // Try common variations of column names
        const get = (...keys) => {
          for (const k of keys) {
            if (row[k] !== undefined && row[k] !== "") return String(row[k]).trim();
          }
          return "";
        };

        return {
          ftth_reference: get("FTTH Reference", "ftth_reference", "FTTH_Reference", "Circuit Reference", "circuit_reference"),
          work_order:     get("Work Order", "work_order", "Work_Order", "WO", "wo"),
          site_type:      get("Site Type", "site_type", "Site_Type", "Type"),
          site_address:   get("Site Address", "site_address", "Site_Address", "Address"),
          indoor_outdoor: get("Indoor/Outdoor", "indoor_outdoor", "Indoor_Outdoor", "Deployment"),
          installation_date: get("Installation Date", "installation_date", "Installation_Date", "Date"),
          postal_code:    get("Postal Code", "postal_code", "Postal_Code", "Postal"),
        };
      }).filter((r) => r.ftth_reference !== ""); // skip blank rows

      if (mapped.length === 0) throw new Error("No valid rows found. Check column headers match expected format.");

      setMessage(`Parsed ${mapped.length} rows. Uploading to database…`);

      // 3. Truncate existing masterlist
      const { error: deleteErr } = await supabase
        .from("site_masterlist")
        .delete()
        .neq("id", 0); // delete all rows

      if (deleteErr) throw new Error(`Failed to clear masterlist: ${deleteErr.message}`);

      // 4. Insert in batches of 500
      const BATCH = 500;
      for (let i = 0; i < mapped.length; i += BATCH) {
        const batch = mapped.slice(i, i + BATCH);
        const { error: insertErr } = await supabase
          .from("site_masterlist")
          .insert(batch);
        if (insertErr) throw new Error(`Failed to insert rows ${i}–${i + batch.length}: ${insertErr.message}`);
        setMessage(`Uploading… ${Math.min(i + BATCH, mapped.length)}/${mapped.length} rows`);
      }

      setRowCount(mapped.length);
      setStatus(STATUS.DONE);
      setMessage("");
    } catch (err) {
      setStatus(STATUS.ERROR);
      setMessage(err.message);
    }
  }

  function handleDrop(e) {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  }

  function reset() {
    setStatus(STATUS.IDLE);
    setMessage("");
    setFileName("");
    setRowCount(0);
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <div className="masterlist-upload">
      <h2>Update Site Masterlist</h2>
      <p className="masterlist-upload__desc">
        Upload the latest masterlist Excel file. This replaces the entire existing list.
      </p>

      {status === STATUS.DONE ? (
        <div className="masterlist-result">
          <div className="masterlist-result__icon">✓</div>
          <div className="masterlist-result__text">
            Masterlist updated — <strong>{rowCount} sites</strong> loaded from <em>{fileName}</em>
          </div>
          <button className="secondary-btn" onClick={reset}>Upload another file</button>
        </div>
      ) : (
        <>
          <div
            className={`masterlist-dropzone ${status === STATUS.PROCESSING ? "masterlist-dropzone--busy" : ""}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            onClick={() => status !== STATUS.PROCESSING && inputRef.current?.click()}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFile(file);
                e.target.value = "";
              }}
            />
            {status === STATUS.PROCESSING ? (
              <div className="masterlist-dropzone__processing">
                <div className="spinner" />
                <div>{message}</div>
              </div>
            ) : (
              <>
                <div className="masterlist-dropzone__icon">📂</div>
                <div className="masterlist-dropzone__label">
                  {fileName ? fileName : "Drop Excel file here or click to browse"}
                </div>
                <div className="masterlist-dropzone__hint">.xlsx / .xls / .csv</div>
              </>
            )}
          </div>

          {status === STATUS.ERROR && (
            <div className="form-error">
              {message}
              <button className="secondary-btn" style={{ marginTop: 8 }} onClick={reset}>Try again</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
