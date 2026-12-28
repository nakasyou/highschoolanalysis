import { AlertCircle, Ban, Check, CircleDot, Minus } from "lucide-react";
import { getNormalizedValueMeta } from "../lib/attributes";
import type { StructuredAttributeItem } from "../server/schools";

export interface AttributeValueProps {
  attribute?: StructuredAttributeItem;
  showSummary?: boolean;
  showGenderNote?: boolean;
}

function StatusIcon({ normalizedValue }: { normalizedValue: string }) {
  switch (normalizedValue) {
    case "allowed":
    case "optional":
      return <Check className="attr-icon" size={14} strokeWidth={2.2} aria-hidden="true" />;
    case "conditional":
    case "restricted":
      return <AlertCircle className="attr-icon" size={14} strokeWidth={2} aria-hidden="true" />;
    case "prohibited":
      return <Ban className="attr-icon" size={14} strokeWidth={2} aria-hidden="true" />;
    case "required":
      return <CircleDot className="attr-icon" size={14} strokeWidth={2} aria-hidden="true" />;
    default:
      return <Minus className="attr-icon" size={14} strokeWidth={2} aria-hidden="true" />;
  }
}

function formatDisplayValue(attribute: StructuredAttributeItem): string {
  if (
    attribute.key === "uniform_policy" &&
    (attribute.displayValue === "指定制服の着用義務" || attribute.displayValue === "制服着用義務")
  ) {
    return "着用義務";
  }
  return attribute.displayValue;
}

export function AttributeValue({
  attribute,
  showSummary = false,
  showGenderNote = showSummary,
}: AttributeValueProps) {
  if (!attribute) {
    return (
      <span className="attr-chip" data-tone="neutral">
        <Minus className="attr-icon" size={14} strokeWidth={2} aria-hidden="true" />
        記載なし
      </span>
    );
  }

  const meta = getNormalizedValueMeta(attribute.normalizedValue);
  const displayValue = formatDisplayValue(attribute);
  const renderGenderNote =
    showGenderNote && attribute.genderScope === "asymmetric" && !displayValue.includes("男女");

  return (
    <div>
      <div className="attr-value-row">
        <span className="attr-chip" data-tone={meta.tone}>
          <StatusIcon normalizedValue={attribute.normalizedValue} />
          {displayValue}
        </span>
        {renderGenderNote && <span className="gender-note">男女差あり</span>}
      </div>
      {showSummary && attribute.detailSummary && (
        <span className="attr-summary">{attribute.detailSummary}</span>
      )}
    </div>
  );
}
