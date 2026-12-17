export function StockPhotoMode({ useAi, onChange, disabled }: {
  useAi: boolean;
  onChange: (useAi: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="field">
      <legend>Product details</legend>
      <div role="group" aria-label="Product entry mode">
        <button type="button" className={`btn sm${useAi ? "" : " primary"}`} aria-pressed={!useAi} onClick={() => onChange(false)}>
          Enter manually
        </button>{" "}
        <button type="button" className={`btn sm${useAi ? " primary" : ""}`} aria-pressed={useAi} onClick={() => onChange(true)}>
          Read photos with AI
        </button>
      </div>
    </fieldset>
  );
}

export function StockPhotoWarning({ front, back }: { front: boolean; back: boolean }) {
  if (front && back) return null;
  const message = !front && !back ? "No product photos added." : front ? "Back photo missing." : "Front photo missing.";
  return <p className="hint" role="status" style={{color: "var(--amber)"}}>{message} You can add photos later.</p>;
}
