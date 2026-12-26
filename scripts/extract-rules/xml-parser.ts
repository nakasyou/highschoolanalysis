/**
 * 決定的・大文字小文字保持・数値文字参照復元の軽量 XML パーサ。
 * LegalRuleML -> Compact JSON 逆変換で使用する。
 */
export interface XmlNode {
  tag: string;
  attrs: Map<string, string>;
  children: Array<XmlNode>;
  text: string;
}

export function escapeXmlText(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\r", "&#13;")
    .replaceAll("\n", "&#10;")
    .replaceAll("\t", "&#9;");
}

export function escapeXmlAttr(text: string): string {
  return escapeXmlText(text).replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

export function decodeXmlEntities(raw: string): string {
  return raw.replaceAll(
    /&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos));/g,
    (_, hex, dec, named) => {
      if (typeof hex === "string" && hex.length > 0) {
        return String.fromCodePoint(Number.parseInt(hex, 16));
      }
      if (typeof dec === "string" && dec.length > 0) {
        return String.fromCodePoint(Number.parseInt(dec, 10));
      }
      if (named === "amp") {
        return "&";
      }
      if (named === "lt") {
        return "<";
      }
      if (named === "gt") {
        return ">";
      }
      if (named === "quot") {
        return '"';
      }
      if (named === "apos") {
        return "'";
      }
      return "";
    },
  );
}

export function parseXml(xml: string): XmlNode {
  let pos = 0;
  const len = xml.length;

  function skipIgnored(): void {
    while (pos < len) {
      // 空白スキップ
      while (pos < len && /\s/.test(xml[pos] ?? "")) {
        pos += 1;
      }
      if (xml.startsWith("<?", pos)) {
        const end = xml.indexOf("?>", pos + 2);
        if (end < 0) {
          throw new Error(`Unterminated processing instruction at ${pos}`);
        }
        pos = end + 2;
        continue;
      }
      if (xml.startsWith("<!--", pos)) {
        const end = xml.indexOf("-->", pos + 4);
        if (end < 0) {
          throw new Error(`Unterminated comment at ${pos}`);
        }
        pos = end + 3;
        continue;
      }
      break;
    }
  }

  function readName(): string {
    const start = pos;
    while (pos < len && !/[\s/>=]/.test(xml[pos] ?? "")) {
      pos += 1;
    }
    return xml.slice(start, pos);
  }

  function parseElement(): XmlNode {
    if (xml[pos] !== "<") {
      throw new Error(`Expected '<' at ${pos}`);
    }
    pos += 1; // '<'
    const tag = readName();
    if (!tag) {
      throw new Error(`Empty tag name at ${pos}`);
    }

    const attrs = new Map<string, string>();
    while (pos < len) {
      while (pos < len && /\s/.test(xml[pos] ?? "")) {
        pos += 1;
      }
      if (xml.startsWith("/>", pos)) {
        pos += 2;
        return { tag, attrs, children: [], text: "" };
      }
      if (xml[pos] === ">") {
        pos += 1;
        break;
      }
      const attrName = readName();
      while (pos < len && /\s/.test(xml[pos] ?? "")) {
        pos += 1;
      }
      if (xml[pos] !== "=") {
        throw new Error(`Expected '=' after attribute ${attrName} at ${pos}`);
      }
      pos += 1;
      while (pos < len && /\s/.test(xml[pos] ?? "")) {
        pos += 1;
      }
      const quote = xml[pos];
      if (quote !== '"' && quote !== "'") {
        throw new Error(`Expected quote for attribute ${attrName} at ${pos}`);
      }
      pos += 1;
      const valStart = pos;
      const valEnd = xml.indexOf(quote, pos);
      if (valEnd < 0) {
        throw new Error(`Unterminated attribute value for ${attrName}`);
      }
      attrs.set(attrName, decodeXmlEntities(xml.slice(valStart, valEnd)));
      pos = valEnd + 1;
    }

    const children: Array<XmlNode> = [];
    const textParts: Array<string> = [];

    while (pos < len) {
      if (xml.startsWith("</", pos)) {
        pos += 2;
        const closeTag = readName();
        while (pos < len && /\s/.test(xml[pos] ?? "")) {
          pos += 1;
        }
        if (xml[pos] !== ">") {
          throw new Error(`Expected '>' after closing tag ${closeTag}`);
        }
        pos += 1;
        if (closeTag !== tag) {
          throw new Error(`Mismatched closing tag: expected </${tag}>, got </${closeTag}>`);
        }
        break;
      }
      if (xml.startsWith("<!--", pos)) {
        const end = xml.indexOf("-->", pos + 4);
        if (end < 0) {
          throw new Error(`Unterminated comment inside <${tag}>`);
        }
        pos = end + 3;
        continue;
      }
      if (xml.startsWith("<![CDATA[", pos)) {
        const end = xml.indexOf("]]>", pos + 9);
        if (end < 0) {
          throw new Error(`Unterminated CDATA inside <${tag}>`);
        }
        textParts.push(xml.slice(pos + 9, end));
        pos = end + 3;
        continue;
      }
      if (xml[pos] === "<") {
        children.push(parseElement());
      } else {
        const nextLt = xml.indexOf("<", pos);
        const end = nextLt < 0 ? len : nextLt;
        textParts.push(decodeXmlEntities(xml.slice(pos, end)));
        pos = end;
      }
    }

    // 子要素がある場合のインデント改行のみ無視し、リーフ要素のテキストは完全保持する
    const text = children.length === 0 ? textParts.join("") : textParts.join("").trim();
    return { tag, attrs, children, text };
  }

  skipIgnored();
  return parseElement();
}
