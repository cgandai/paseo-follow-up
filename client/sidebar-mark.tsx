import type { ReactNode } from "react";
import { View } from "react-native";
import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { Icon, SidebarRow, type SidebarRowProps } from "@getpaseo/plugin/client/ui";
import { FOLLOW_UP_ICON } from "./follow-up-icon";
import { ROW_MARK } from "../shared/sidebar-rows";

/**
 * Follow-up's mark on its sidebar rows (invariant 429). Catch up, Dispatch and Pull requests draw through
 * `OwnedSidebarRow`; Follow-up's own row draws the glyph as its icon and needs none.
 */
type Theme = PluginSidebarItemProps["theme"];
type RowIcon = NonNullable<SidebarRowProps["icon"]>;

/** End mark: 12 px, muted and faint, so the row's name and count stay first. */
export const END_MARK = { size: 12, opacity: 0.55 } as const;
/** Corner mark: the glyph's box against the row icon's box, and the ring that cuts it out of the icon under it. */
export const CORNER_MARK = { ratio: 0.62, ring: 1.5 } as const;

export function EndMark({ theme }: { theme: Theme }) {
  return <View testID="follow-up-row-mark" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ opacity: END_MARK.opacity }}>
    <Icon icon={FOLLOW_UP_ICON} size={END_MARK.size} color={theme.colors.foregroundMuted} />
  </View>;
}

/** The row's own icon with Follow-up's glyph on its bottom-right corner, cut out of it by a ring of the sidebar's colour. */
export function cornerIcon(icon: RowIcon, ring: string) {
  return function CornerMarkedIcon({ size, color }: { size: number; color: string }) {
    const mark = Math.round(size * CORNER_MARK.ratio);
    const box = mark + CORNER_MARK.ring * 2;
    return <View style={{ width: size, height: size }}>
      <Icon {...(typeof icon === "string" ? { name: icon } : { icon })} size={size} color={color} />
      <View testID="follow-up-row-mark" style={{ position: "absolute", right: -CORNER_MARK.ring - 1, bottom: -CORNER_MARK.ring - 1, width: box, height: box, borderRadius: box / 2, alignItems: "center", justifyContent: "center", backgroundColor: ring }}>
        <Icon icon={FOLLOW_UP_ICON} size={mark} color={color} />
      </View>
    </View>;
  };
}

/** The sidebar's background, which the corner ring matches. */
const sidebarColor = (theme: Theme) => theme.colors.surface0;

/** Where the mark goes for one row: pure, so the test reads it without a host. */
export function ownedRowParts({ icon, trailing, theme, mark = ROW_MARK }: { icon: RowIcon; trailing: ReactNode; theme: Theme; mark?: "end" | "corner" }): { icon: RowIcon; trailing: ReactNode } {
  if (mark === "corner") return { icon: cornerIcon(icon, sidebarColor(theme)) as RowIcon, trailing };
  return {
    icon,
    trailing: <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>{trailing ?? null}<EndMark theme={theme} /></View>,
  };
}

/** A Follow-up row in Paseo's sidebar, with Follow-up's mark (invariant 429). */
export function OwnedSidebarRow({ theme, icon, trailing, ...rest }: Omit<SidebarRowProps, "icon"> & { icon: RowIcon; theme: Theme }) {
  return <SidebarRow {...rest} {...ownedRowParts({ icon, trailing, theme })} />;
}
