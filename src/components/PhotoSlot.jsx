import { useRef, useState } from "react";

export default function PhotoSlot({ label, sublabel, file, onFile, onClear }) {
  const inputRef = useRef(null);
  const [dragOver, setDragOver] = useState(false);

  function handleDrop(e) {
    e.preventDefault();
    setDragOver(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) onFile(dropped);
  }

  function handlePick() {
    inputRef.current?.click();
  }

  return (
    <div
      className={`photo-slot ${file ? "photo-slot--filled" : ""} ${
        dragOver ? "photo-slot--drag" : ""
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
      onClick={!file ? handlePick : undefined}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const picked = e.target.files?.[0];
          if (picked) onFile(picked);
        }}
      />

      {file ? (
        <>
          <img src={file.previewUrl} alt={label} className="photo-slot__preview" />
          <div className="photo-slot__filename" title={file.name}>
            {file.name}
          </div>
          <button
            type="button"
            className="photo-slot__clear"
            onClick={(e) => {
              e.stopPropagation();
              onClear();
            }}
            aria-label={`Remove ${label}`}
          >
            ×
          </button>
        </>
      ) : (
        <>
          <div className="photo-slot__icon">+</div>
          <div className="photo-slot__label">{label}</div>
          {sublabel && <div className="photo-slot__sublabel">{sublabel}</div>}
        </>
      )}
    </div>
  );
}
