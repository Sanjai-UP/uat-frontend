import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabaseClient";

const MIN_CHARS = 2;
const DEBOUNCE_MS = 250;

export default function FtthSearch({ onSelect }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const debounceRef = useRef(null);
  const containerRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (query.trim().length < MIN_CHARS) {
      setResults([]);
      return;
    }

    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from("site_masterlist")
        .select("*")
        .ilike("ftth_reference", `%${query.trim()}%`)
        .limit(20);

      setLoading(false);
      if (!error) {
        setResults(data ?? []);
        setOpen(true);
      }
    }, DEBOUNCE_MS);

    return () => clearTimeout(debounceRef.current);
  }, [query]);

  function handlePick(row) {
    onSelect(row);
    setQuery(row.ftth_reference);
    setOpen(false);
  }

  return (
    <div className="ftth-search" ref={containerRef}>
      <label className="form-field">
        FTTH / Circuit reference
        <input
          type="text"
          placeholder="Type to search…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => results.length > 0 && setOpen(true)}
          autoComplete="off"
        />
      </label>

      {open && (
        <div className="ftth-search__dropdown">
          {loading && <div className="ftth-search__status">Searching…</div>}
          {!loading && results.length === 0 && query.trim().length >= MIN_CHARS && (
            <div className="ftth-search__status">No matches found</div>
          )}
          {!loading &&
            results.map((row) => (
              <button
                type="button"
                key={row.id}
                className="ftth-search__option"
                onClick={() => handlePick(row)}
              >
                <div className="ftth-search__option-ref">{row.ftth_reference}</div>
                <div className="ftth-search__option-addr">
                  {row.site_address} {row.postal_code ? `(${row.postal_code})` : ""}
                </div>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
