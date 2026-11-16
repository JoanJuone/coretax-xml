/**
 * Characters XML 1.0 cannot carry, even escaped: C0 controls other than tab,
 * line feed and carriage return, the noncharacters U+FFFE and U+FFFF, and
 * unpaired surrogates. The validator and the XML writer share this rule.
 */
// eslint-disable-next-line no-control-regex
export const UNREPRESENTABLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
