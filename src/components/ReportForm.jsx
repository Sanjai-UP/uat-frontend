import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import PhotoSlot from "./PhotoSlot";
import FtthSearch from "./FtthSearch";

const STATUS = {
  IDLE: "idle",
  LOADING_TEMPLATE: "loading_template",
  SAVING: "saving",
  GENERATING: "generating",
  DONE: "done",
  ERROR: "error",
};

const MASTERLIST_FIELD_MAP = {
  work_order: "work_order_ref",
  site_type: "site_type",
  site_address: "site_address",
  indoor_outdoor: "indoor_outdoor",
  installation_date: "installation_date",
};

// Fields auto-computed by the edge function — never shown in the form.
const HIDDEN_FIELDS = new Set(["a2_conduit_length"]);

export default function ReportForm({ session }) {
  const [template, setTemplate] = useState(null);
  const [fieldValues, setFieldValues] = useState({});
  const [photos, setPhotos] = useState({});
  const [status, setStatus] = useState(STATUS.LOADING_TEMPLATE);
  const [errorMsg, setErrorMsg] = useState("");
  const [downloadUrl, setDownloadUrl] = useState(null);
  const [multiMatchOptions, setMultiMatchOptions] = useState(null);

  // One ref per photo group for multi-select
  const multiInputRefs = useRef({});

  useEffect(() => {
    loadTemplate();
  }, []);

  async function loadTemplate() {
    setStatus(STATUS.LOADING_TEMPLATE);
    setErrorMsg("");
    const { data, error } = await supabase
      .from("report_templates")
      .select("*")
      .eq("is_active", true)
      .limit(1)
      .single();

    if (error || !data) {
      setErrorMsg(error?.message ?? "No active template found.");
      setStatus(STATUS.ERROR);
      return;
    }
    setTemplate(data);
    setStatus(STATUS.IDLE);
  }

  function updateField(key, value) {
    setFieldValues((prev) => ({ ...prev, [key]: value }));
  }

  async function handleFtthSelect(initialRow) {
    updateField("ftth_ref", initialRow.ftth_reference);
    const { data, error } = await supabase
      .from("site_masterlist")
      .select("*")
      .eq("ftth_reference", initialRow.ftth_reference);

    if (error || !data || data.length === 0) { applyMasterlistRow(initialRow); return; }
    if (data.length === 1) { applyMasterlistRow(data[0]); }
    else { setMultiMatchOptions(data); }
  }

  function applyMasterlistRow(row) {
    setFieldValues((prev) => {
      const next = { ...prev, ftth_ref: row.ftth_reference };
      for (const [masterlistKey, formKey] of Object.entries(MASTERLIST_FIELD_MAP)) {
        if (row[masterlistKey] != null && row[masterlistKey] !== "") {
          next[formKey] = row[masterlistKey];
        }
      }
      return next;
    });
    setMultiMatchOptions(null);
  }

  function setPhotoForSlot(tagKey, file) {
    const previewUrl = URL.createObjectURL(file);
    setPhotos((prev) => ({ ...prev, [tagKey]: { file, previewUrl, name: file.name } }));
  }

  function clearPhotoForSlot(tagKey) {
    setPhotos((prev) => {
      const next = { ...prev };
      if (next[tagKey]) URL.revokeObjectURL(next[tagKey].previewUrl);
      delete next[tagKey];
      return next;
    });
  }

  // Multi-select handler: assign files to slots in order
  function handleMultiSelect(slot, files) {
    const fileArray = Array.from(files).slice(0, slot.count);
    fileArray.forEach((file, i) => {
      const tagKey = slot.count > 1 ? `${slot.key}_${i + 1}` : slot.key;
      const previewUrl = URL.createObjectURL(file);
      setPhotos((prev) => ({ ...prev, [tagKey]: { file, previewUrl, name: file.name } }));
    });
  }

  function getSlotTagKeys(slot) {
    return Array.from({ length: slot.count }, (_, i) =>
      slot.count > 1 ? `${slot.key}_${i + 1}` : slot.key
    );
  }

  function countFilled(slot) {
    return getSlotTagKeys(slot).filter((k) => photos[k]).length;
  }

  function getMissing() {
    const missingFields = (template?.schema?.fields ?? [])
      .filter((f) => f.required && !HIDDEN_FIELDS.has(f.key) && !fieldValues[f.key]?.trim?.())
      .map((f) => f.label);

    if (!fieldValues["throughput_ip"]?.trim?.()) {
      missingFields.push("Throughput Test IP");
    }

    const missingPhotos = [];
    for (const slot of template?.schema?.photo_slots ?? []) {
      const optionalCount = slot.optional_count ?? 0;
      const requiredCount = slot.count - optionalCount;
      for (let i = 1; i <= slot.count; i++) {
        const tagKey = slot.count > 1 ? `${slot.key}_${i}` : slot.key;
        if (i <= requiredCount && !photos[tagKey]) {
          missingPhotos.push(`${slot.label}${slot.count > 1 ? ` (${i}/${slot.count})` : ""}`);
        }
      }
    }
    return { missingFields, missingPhotos };
  }

  async function handleGenerate() {
    const { missingFields, missingPhotos } = getMissing();
    if (missingFields.length || missingPhotos.length) {
      setErrorMsg(`Missing: ${[...missingFields, ...missingPhotos].join(", ")}`);
      setStatus(STATUS.ERROR);
      return;
    }

    setErrorMsg("");
    setDownloadUrl(null);

    try {
      setStatus(STATUS.SAVING);
      const { data: submission, error: insertErr } = await supabase
        .from("report_submissions")
        .insert({
          template_id: template.id,
          status: "draft",
          field_values: fieldValues,
          photo_paths: {},
          created_by: session.user.id,
        })
        .select()
        .single();

      if (insertErr) throw new Error(`Failed to create submission: ${insertErr.message}`);
      const submissionId = submission.id;

      const photoPaths = {};
      for (const [tagKey, photo] of Object.entries(photos)) {
        const ext = photo.name.split(".").pop() || "jpg";
        const path = `${submissionId}/${tagKey}.${ext}`;
        const { error: uploadErr } = await supabase.storage
          .from("submission-photos")
          .upload(path, photo.file, { upsert: true });
        if (uploadErr) throw new Error(`Failed to upload photo "${tagKey}": ${uploadErr.message}`);
        photoPaths[tagKey] = path;
      }

      const { error: updateErr } = await supabase
        .from("report_submissions")
        .update({ photo_paths: photoPaths, status: "submitted" })
        .eq("id", submissionId);
      if (updateErr) throw new Error(`Failed to save photo paths: ${updateErr.message}`);

      setStatus(STATUS.GENERATING);
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session.access_token;

      const resp = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/generate-docx`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ submission_id: submissionId }),
        }
      );

      const result = await resp.json();
      if (!resp.ok || !result.success) throw new Error(result.error ?? `Generation failed (HTTP ${resp.status})`);

      setDownloadUrl(result.download_url);
      setStatus(STATUS.DONE);
    } catch (err) {
      setErrorMsg(err.message);
      setStatus(STATUS.ERROR);
    }
  }

  function handleStartNew() {
    Object.values(photos).forEach((p) => URL.revokeObjectURL(p.previewUrl));
    setFieldValues({});
    setPhotos({});
    setDownloadUrl(null);
    setErrorMsg("");
    setMultiMatchOptions(null);
    setStatus(STATUS.IDLE);
  }

  if (status === STATUS.LOADING_TEMPLATE) return <div className="centered-message">Loading template…</div>;
  if (!template) return <div className="centered-message centered-message--error">{errorMsg || "No template available."}</div>;

  const busy = status === STATUS.SAVING || status === STATUS.GENERATING;

  return (
    <div className="report-form">
      <header className="report-form__header">
        <div>
          <div className="report-form__brand">UPCom</div>
          <h1>{template.name}</h1>
          {template.description && <p>{template.description}</p>}
        </div>
        <button className="signout-btn" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </header>

      {status === STATUS.DONE ? (
        <div className="result-card">
          <div className="result-card__icon">✓</div>
          <h2>Report generated</h2>
          <p>Your completed UAT report is ready to download.</p>
          <a className="download-btn" href={downloadUrl} target="_blank" rel="noopener noreferrer">Download .docx</a>
          <button className="secondary-btn" onClick={handleStartNew}>Start a new report</button>
        </div>
      ) : (
        <>
          {groupBySection(template.schema.fields).map(([section, fields]) => (
            <section key={section} className="form-section">
              <h2>{section}</h2>
              <div className="form-grid">
                {fields.map((f) => {
                  if (HIDDEN_FIELDS.has(f.key)) return null;
                  return (
                    <label key={f.key} className="form-field">
                      {f.key === "ftth_ref" ? (
                        <FtthSearch onSelect={handleFtthSelect} />
                      ) : f.type === "select" ? (
                        <>
                          {f.label}
                          <select value={fieldValues[f.key] ?? ""} onChange={(e) => updateField(f.key, e.target.value)}>
                            <option value="" disabled>Select…</option>
                            {f.options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                          </select>
                        </>
                      ) : f.type === "date" ? (
                        <>
                          {f.label}
                          <input type="date" value={fieldValues[f.key] ?? ""} onChange={(e) => updateField(f.key, e.target.value)} />
                        </>
                      ) : (
                        <>
                          {f.label}
                          <input type="text" placeholder={f.placeholder ?? ""} value={fieldValues[f.key] ?? ""} onChange={(e) => updateField(f.key, e.target.value)} />
                        </>
                      )}
                    </label>
                  );
                })}

                {section === "3. Physical Inspection Report" && (
                  <label key="throughput_ip" className="form-field">
                    Throughput Test IP
                    <input
                      type="text"
                      placeholder="e.g. 118.201.79.206"
                      value={fieldValues["throughput_ip"] ?? ""}
                      onChange={(e) => updateField("throughput_ip", e.target.value)}
                    />
                  </label>
                )}
              </div>
            </section>
          ))}

          {/* ── Photos ── */}
          <section className="form-section">
            <h2>Photos</h2>
            {template.schema.photo_slots.map((slot) => {
              const filled = countFilled(slot);
              const optionalCount = slot.optional_count ?? 0;
              const requiredCount = slot.count - optionalCount;

              return (
                <div key={slot.key} className="photo-group">
                  <div className="photo-group__header">
                    <div>
                      <div className="photo-group__title">{slot.label}</div>
                      {slot.description && <div className="photo-group__desc">{slot.description}</div>}
                    </div>

                    {/* Multi-select button — only shown for groups with >1 slot */}
                    {slot.count > 1 && (
                      <>
                        <input
                          ref={(el) => (multiInputRefs.current[slot.key] = el)}
                          type="file"
                          accept="image/*"
                          multiple
                          hidden
                          onChange={(e) => {
                            if (e.target.files?.length) handleMultiSelect(slot, e.target.files);
                            e.target.value = "";
                          }}
                        />
                        <button
                          type="button"
                          className="multi-upload-btn"
                          onClick={() => multiInputRefs.current[slot.key]?.click()}
                        >
                          {filled > 0
                            ? `${filled}/${slot.count} selected — re-select all`
                            : `Select all ${slot.count} photos at once`}
                        </button>
                      </>
                    )}
                  </div>

                  <div className="photo-group__grid">
                    {Array.from({ length: slot.count }).map((_, i) => {
                      const tagKey = slot.count > 1 ? `${slot.key}_${i + 1}` : slot.key;
                      const isOptional = i + 1 > requiredCount;
                      const baseLabel = slot.count > 1 ? `${slot.label} (${i + 1}/${slot.count})` : slot.label;
                      return (
                        <PhotoSlot
                          key={tagKey}
                          label={isOptional ? `${baseLabel} — optional` : baseLabel}
                          file={photos[tagKey]}
                          onFile={(file) => setPhotoForSlot(tagKey, file)}
                          onClear={() => clearPhotoForSlot(tagKey)}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>

          {errorMsg && <div className="form-error">{errorMsg}</div>}

          <div className="form-actions">
            <button className="generate-btn" onClick={handleGenerate} disabled={busy}>
              {status === STATUS.SAVING ? "Saving…" : status === STATUS.GENERATING ? "Generating report…" : "Generate report"}
            </button>
          </div>
        </>
      )}

      {multiMatchOptions && (
        <div className="modal-overlay" onClick={() => setMultiMatchOptions(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>Multiple sites use this FTTH reference</h3>
            <p>Pick the correct site address for this report:</p>
            <div className="modal-options">
              {multiMatchOptions.map((row) => (
                <button key={row.id} className="modal-option" onClick={() => applyMasterlistRow(row)}>
                  <div className="modal-option__addr">{row.site_address}</div>
                  <div className="modal-option__meta">
                    {row.postal_code ? `Postal: ${row.postal_code} · ` : ""}
                    {row.work_order ? `WO: ${row.work_order}` : ""}
                  </div>
                </button>
              ))}
            </div>
            <button className="secondary-btn" onClick={() => setMultiMatchOptions(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

function groupBySection(fields) {
  const order = [];
  const map = new Map();
  for (const f of fields) {
    const key = f.section ?? "Details";
    if (!map.has(key)) { map.set(key, []); order.push(key); }
    map.get(key).push(f);
  }
  return order.map((key) => [key, map.get(key)]);
}
