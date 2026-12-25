import { getNormalizedValueMeta } from "../lib/attributes";
import type { StructuredAttributeItem } from "../server/schools";

export interface AttributeValueProps {
  attribute?: StructuredAttributeItem;
  showSummary?: boolean;
  showGenderNote?: boolean;
}

export function AttributeValue({
  attribute,
  showSummary = false,
  showGenderNote = showSummary,
}: AttributeValueProps) {
  if (!attribute) {
    return (
      <span className="attr-chip" data-tone="neutral">
        <span className="attr-dot" aria-hidden="true" />
        記載なし
      </span>
    );
  }

  const meta = getNormalizedValueMeta(attribute.normalizedValue);
  const renderGenderNote =
    showGenderNote &&
    attribute.genderScope === "asymmetric" &&
    !attribute.displayValue.includes("男女");

  return (
    <div>
      <div className="attr-value-row">
        <span className="attr-chip" data-tone={meta.tone}>
          <span className="attr-dot" aria-hidden="true" />
          {attribute.displayValue}
        </span>
        {renderGenderNote && <span className="gender-note">男女差あり</span>}
      </div>
      {showSummary && attribute.detailSummary && (
        <span className="attr-summary">{attribute.detailSummary}</span>
      )}
    </div>
  );
}
