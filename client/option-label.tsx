import type { Ref } from "react";
import type { StyleProp, TextStyle } from "react-native";
import { RichText } from "./rich-text";
import type { TextRoleName } from "./type-scale";
import type { Colors } from "./theme";

export { optionWords } from "../shared/option-label";

/**
 * A question's option label, drawn the one way every surface draws it (invariant 1029, `option-labels-render-one-way`):
 * its Markdown read by RichText, so "`30_000` ms" shows code, never its backticks. Home's answer chips, the option rows
 * of Needs you, the side panel, the workspace view, Catch up and the brief's decisions all draw it here. `plain` keeps
 * it inert inside a pressable chip (the chip is the tap target); `textRef` is the drawn line, for a cut check.
 * Words without marks (a spoken name, a toast, a hover card) come from `optionWords`.
 */
export function OptionLabel({ children, style, numberOfLines, plain = false, linkColor, textRef, textRole, markdown }: {
  children: string; style?: StyleProp<TextStyle>; numberOfLines?: number; plain?: boolean; linkColor?: string; textRef?: Ref<unknown>; markdown?: Colors;
  /** Which of Paseo's size settings the label follows (RichText's `textRole`); unset, an agent's words are Content. */ textRole?: TextRoleName;
}) {
  return <RichText plain={plain} numberOfLines={numberOfLines} linkColor={linkColor} textRef={textRef} textRole={textRole} markdown={markdown} style={style}>{children}</RichText>;
}
