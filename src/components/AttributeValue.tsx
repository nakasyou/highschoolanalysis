import { getNormalizedValueMeta } from "../lib/attributes";
import type { StructuredAttributeItem } from "../server/schools";

export interface AttributeValueProps {
  attribute?: StructuredAttributeItem;
  showSummary?: boolean;
}

export function AttributeValue({ attribute, showSummary = false }: AttributeValueProps) {
  if (!attribute) {
    return (
      <span className="attr-chip" data-tone="neutral">
        <span className="attr-dot" aria-hidden="true" />
        記載なし
      </span>
    );
  }

  const meta = getNormalizedValueMeta(attribute.normalizedValue);
  const showGenderNote = attribute.genderScope === "asymmetric";

  return (
    <div>
      <span className="attr-chip" data-tone={meta.tone}>
        <span className="attr-dot" aria-hidden="true" />
        {attribute.displayValue}
      </span>
      {showGenderNote && <span className="gender-note">男女差あり</span>}
      {showSummary && attribute.detailSummary && (
        <span className="attr-summary">{attribute.detailSummary}</span>
      )}
    </div>
  );
}
